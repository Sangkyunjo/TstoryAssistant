import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { spawn } from "child_process";

/**
 * Windows NTSTATUS exit codes that indicate the child process failed to
 * *initialize* (DLL load / desktop-heap / console allocation races) rather
 * than to run. These are frequently transient — retrying the spawn usually
 * succeeds. 0xC0000142 (STATUS_DLL_INIT_FAILED) is the one users hit when
 * `claude --print` is launched from a non-interactive console session.
 */
const WIN_INIT_FAILURE_CODES = new Set([
  3221225794, // 0xC0000142 STATUS_DLL_INIT_FAILED
  3221225477, // 0xC0000005 STATUS_ACCESS_VIOLATION (occasionally transient at init)
  3221226505, // 0xC0000409 STATUS_STACK_BUFFER_OVERRUN
]);

function describeClaudeExit(code, stderr) {
  if (stderr) return stderr;
  if (WIN_INIT_FAILURE_CODES.has(code)) {
    return (
      `claude CLI가 시작에 실패했습니다 (Windows 초기화 오류, exit ${code} / 0x${(code >>> 0).toString(16)}). ` +
      `보통 일시적이라 다시 시도하면 해결되지만, 계속된다면: ` +
      `① 새 터미널에서 'claude --print'가 동작하는지 확인하고, ` +
      `② Claude CLI를 최신 버전으로 업데이트한 뒤, ` +
      `③ 그래도 안 되면 CLAUDE_CLI_PATH 환경변수에 claude 실행 파일의 전체 경로를 지정하세요.`
    );
  }
  return `claude exited with code ${code}`;
}

/**
 * Spawn `claude --print`, feed the prompt over stdin, and resolve with the
 * trimmed stdout. Retries automatically on transient Windows init failures.
 * Honors the CLAUDE_CLI_PATH env override (full path to the claude binary).
 */
function runClaudeCli(prompt, attempt = 0) {
  const MAX_ATTEMPTS = 3;
  return new Promise((resolve) => {
    const cliPath = process.env.CLAUDE_CLI_PATH;
    // With an explicit path we can skip the shell entirely (more robust);
    // otherwise rely on the shell to resolve `claude` (.cmd/.ps1) via PATH.
    const command = cliPath || "claude";
    const child = spawn(command, ["--print"], {
      shell: !cliPath,
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
      timeout: 120_000,
    });

    let stdout = "";
    let stderr = "";

    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    // Ignore EPIPE if the child died before we finished writing the prompt.
    child.stdin.on("error", () => {});

    child.on("close", (code) => {
      if (code === 0) {
        resolve({ ok: true, text: stdout.trim() });
        return;
      }
      if (WIN_INIT_FAILURE_CODES.has(code) && attempt < MAX_ATTEMPTS - 1) {
        const backoff = 300 * (attempt + 1);
        setTimeout(
          () => runClaudeCli(prompt, attempt + 1).then(resolve),
          backoff
        );
        return;
      }
      resolve({ ok: false, error: describeClaudeExit(code, stderr.trim()) });
    });

    child.on("error", (err) => {
      resolve({ ok: false, error: `Failed to spawn claude CLI: ${err.message}` });
    });

    child.stdin.end(prompt);
  });
}

/**
 * Vite plugin: local Claude CLI proxy for AI review.
 * Adds POST /api/review that pipes the prompt through `claude --print`,
 * consuming Claude MAX subscription tokens instead of external API credits.
 */
function claudeCliProxy() {
  const register = (server) => {
    server.middlewares.use("/api/review", (req, res) => {
        if (req.method !== "POST") {
          res.writeHead(405, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Method not allowed" }));
          return;
        }

        let body = "";
        req.on("data", (chunk) => (body += chunk));
        req.on("end", async () => {
          let responded = false;
          const respond = (status, json) => {
            if (responded) return;
            responded = true;
            res.writeHead(status, { "Content-Type": "application/json" });
            res.end(JSON.stringify(json));
          };
          try {
            const { prompt } = JSON.parse(body);
            if (!prompt || typeof prompt !== "string") {
              respond(400, { error: "prompt is required" });
              return;
            }

            const result = await runClaudeCli(prompt);
            if (result.ok) {
              respond(200, { text: result.text });
            } else {
              respond(500, { error: result.error });
            }
          } catch {
            respond(400, { error: "Invalid JSON body" });
          }
        });
      });
  };
  return {
    name: "claude-cli-proxy",
    configureServer: register,
    configurePreviewServer: register,
  };
}

/**
 * Vite plugin: file extraction & URL fetch proxy.
 * - POST /api/extract-file  — extracts text from uploaded files (PDF, DOCX, TXT, JSON, etc.)
 * - POST /api/fetch-url     — fetches a web page and strips HTML to plain text
 */
function fileExtractProxy() {
  const register = (server) => {
      // ── Extract text from uploaded file (base64-encoded in JSON body) ──
      server.middlewares.use("/api/extract-file", (req, res, next) => {
        if (req.method !== "POST") {
          res.writeHead(405, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Method not allowed" }));
          return;
        }

        const chunks = [];
        req.on("data", (chunk) => chunks.push(chunk));
        req.on("end", async () => {
          try {
            const raw = Buffer.concat(chunks).toString();
            if (!raw) {
              res.writeHead(400, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ error: "요청 본문이 비어 있습니다." }));
              return;
            }
            const body = JSON.parse(raw);
            const { filename, data } = body; // data = base64 string
            if (!filename || !data) {
              res.writeHead(400, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ error: "filename and data are required" }));
              return;
            }

            const buffer = Buffer.from(data, "base64");
            if (buffer.length > 20 * 1024 * 1024) {
              res.writeHead(413, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ error: "파일 크기가 20MB를 초과합니다." }));
              return;
            }
            const ext = filename.split(".").pop().toLowerCase();
            let text = "";

            if (["txt", "md", "csv", "log"].includes(ext)) {
              text = buffer.toString("utf-8");
            } else if (ext === "json") {
              text = buffer.toString("utf-8");
              // Pretty-print if valid JSON
              try { text = JSON.stringify(JSON.parse(text), null, 2); } catch { /* keep raw */ }
            } else if (ext === "docx") {
              const mammoth = await import("mammoth");
              const result = await mammoth.default.extractRawText({ buffer });
              text = result.value;
            } else if (ext === "pdf") {
              const pdfParse = (await import("pdf-parse")).default;
              const result = await pdfParse(buffer);
              text = result.text;
            } else {
              text = `[지원하지 않는 파일 형식: .${ext}]`;
            }

            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ text: text.slice(0, 80000) }));
          } catch (err) {
            if (!res.headersSent) {
              res.writeHead(500, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ error: `파일 추출 실패: ${err.message}` }));
            }
          }
        });
        req.on("error", () => {
          if (!res.headersSent) {
            res.writeHead(500, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: "요청 읽기 실패" }));
          }
        });
      });

      // ── Fetch YouTube transcript ──
      server.middlewares.use("/api/fetch-youtube", (req, res) => {
        if (req.method !== "POST") {
          res.writeHead(405, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Method not allowed" }));
          return;
        }
        let body = "";
        req.on("data", (c) => (body += c));
        req.on("end", async () => {
          try {
            const { url } = JSON.parse(body);
            if (!url || typeof url !== "string") {
              res.writeHead(400, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ error: "url is required" }));
              return;
            }

            // Extract video ID from any YouTube URL form
            const m = url.match(/(?:v=|\/shorts\/|\/live\/|\/embed\/|youtu\.be\/)([A-Za-z0-9_-]{11})/);
            if (!m) {
              res.writeHead(400, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ error: "YouTube 영상 ID를 찾을 수 없습니다." }));
              return;
            }
            const videoId = m[1];

            const pageResp = await fetch(`https://www.youtube.com/watch?v=${videoId}&hl=ko`, {
              headers: {
                "User-Agent": "Mozilla/5.0 (TistoryBlogAssistant)",
                "Accept-Language": "ko,en;q=0.8",
              },
              signal: AbortSignal.timeout(15000),
            });
            const html = await pageResp.text();

            const title = (html.match(/<title>(.*?)<\/title>/i) || [])[1]?.replace(/ - YouTube$/, "") || "";

            // Locate ytInitialPlayerResponse → captionTracks
            const prMatch = html.match(/ytInitialPlayerResponse\s*=\s*(\{.+?\})\s*;\s*(?:var|<\/script>)/s)
              || html.match(/"captionTracks":(\[.*?\])/s);
            let tracks = null;
            if (prMatch) {
              try {
                if (prMatch[0].startsWith('"captionTracks"')) {
                  tracks = JSON.parse(prMatch[1]);
                } else {
                  const pr = JSON.parse(prMatch[1]);
                  tracks = pr?.captions?.playerCaptionsTracklistRenderer?.captionTracks || null;
                }
              } catch { /* fallthrough */ }
            }

            // Shortsdescription fallback — use video description/title if captions missing
            const descMatch = html.match(/"shortDescription":"((?:\\.|[^"\\])*)"/);
            const description = descMatch ? descMatch[1].replace(/\\n/g, "\n").replace(/\\"/g, '"').replace(/\\\\/g, "\\") : "";

            if (!tracks || tracks.length === 0) {
              if (description) {
                res.writeHead(200, { "Content-Type": "application/json" });
                res.end(JSON.stringify({
                  text: `[자막이 없어 영상 설명을 사용합니다]\n제목: ${title}\n\n${description}`.slice(0, 80000),
                  title,
                }));
                return;
              }
              res.writeHead(404, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ error: "자막과 설명을 모두 찾을 수 없는 영상입니다." }));
              return;
            }

            // Prefer Korean → English → first available; avoid auto-translate when possible
            const pickTrack = (arr) =>
              arr.find((t) => t.languageCode === "ko" && t.kind !== "asr") ||
              arr.find((t) => t.languageCode === "ko") ||
              arr.find((t) => t.languageCode === "en" && t.kind !== "asr") ||
              arr.find((t) => t.languageCode === "en") ||
              arr[0];
            const track = pickTrack(tracks);
            const captionUrl = track.baseUrl.replace(/&fmt=\w+/, "");

            const capResp = await fetch(captionUrl, {
              headers: { "User-Agent": "Mozilla/5.0 (TistoryBlogAssistant)" },
              signal: AbortSignal.timeout(15000),
            });
            const xml = await capResp.text();

            const decode = (s) => s
              .replace(/&amp;/g, "&")
              .replace(/&lt;/g, "<")
              .replace(/&gt;/g, ">")
              .replace(/&quot;/g, '"')
              .replace(/&#39;/g, "'")
              .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n));
            const lines = [];
            const re = /<text[^>]*>([\s\S]*?)<\/text>/g;
            let mm;
            while ((mm = re.exec(xml)) !== null) {
              const line = decode(mm[1].replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
              if (line) lines.push(line);
            }
            const transcript = lines.join("\n");
            if (!transcript) {
              res.writeHead(404, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ error: "자막을 파싱하지 못했습니다." }));
              return;
            }

            const combined = `제목: ${title}\n언어: ${track.languageCode}${track.kind === "asr" ? " (자동생성)" : ""}\n\n[자막]\n${transcript}`;
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ text: combined.slice(0, 80000), title }));
          } catch (err) {
            if (!res.headersSent) {
              res.writeHead(500, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ error: `YouTube 가져오기 실패: ${err.message}` }));
            }
          }
        });
      });

      // ── Fetch web page and extract text ──
      server.middlewares.use("/api/fetch-url", (req, res) => {
        if (req.method !== "POST") {
          res.writeHead(405, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Method not allowed" }));
          return;
        }

        let body = "";
        req.on("data", (chunk) => (body += chunk));
        req.on("end", async () => {
          try {
            const { url } = JSON.parse(body);
            if (!url || typeof url !== "string") {
              res.writeHead(400, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ error: "url is required" }));
              return;
            }

            // Basic URL validation — only allow http/https
            let parsed;
            try { parsed = new URL(url); } catch {
              res.writeHead(400, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ error: "유효하지 않은 URL입니다." }));
              return;
            }
            if (!["http:", "https:"].includes(parsed.protocol)) {
              res.writeHead(400, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ error: "HTTP/HTTPS URL만 지원합니다." }));
              return;
            }

            const response = await fetch(url, {
              headers: { "User-Agent": "Mozilla/5.0 (TistoryBlogAssistant)" },
              signal: AbortSignal.timeout(15000),
            });
            const html = await response.text();

            // Strip scripts, styles, tags → plain text
            const text = html
              .replace(/<script[\s\S]*?<\/script>/gi, "")
              .replace(/<style[\s\S]*?<\/style>/gi, "")
              .replace(/<nav[\s\S]*?<\/nav>/gi, "")
              .replace(/<footer[\s\S]*?<\/footer>/gi, "")
              .replace(/<header[\s\S]*?<\/header>/gi, "")
              .replace(/<[^>]+>/g, " ")
              .replace(/&nbsp;/g, " ")
              .replace(/&amp;/g, "&")
              .replace(/&lt;/g, "<")
              .replace(/&gt;/g, ">")
              .replace(/&quot;/g, '"')
              .replace(/&#39;/g, "'")
              .replace(/\s+/g, " ")
              .trim();

            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ text: text.slice(0, 80000), title: (html.match(/<title>(.*?)<\/title>/i) || [])[1] || "" }));
          } catch (err) {
            res.writeHead(500, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: `URL 가져오기 실패: ${err.message}` }));
          }
        });
      });
  };
  return {
    name: "file-extract-proxy",
    configureServer: register,
    configurePreviewServer: register,
  };
}

export default defineConfig({
  plugins: [react(), claudeCliProxy(), fileExtractProxy()],
  base: "./",
});
