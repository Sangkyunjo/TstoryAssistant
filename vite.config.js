import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { spawn } from "child_process";

/**
 * Vite plugin: local Claude CLI proxy for AI review.
 * Adds POST /api/review that pipes the prompt through `claude --print`,
 * consuming Claude MAX subscription tokens instead of external API credits.
 */
function claudeCliProxy() {
  return {
    name: "claude-cli-proxy",
    configureServer(server) {
      server.middlewares.use("/api/review", (req, res) => {
        if (req.method !== "POST") {
          res.writeHead(405, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Method not allowed" }));
          return;
        }

        let body = "";
        req.on("data", (chunk) => (body += chunk));
        req.on("end", () => {
          try {
            const { prompt } = JSON.parse(body);
            if (!prompt || typeof prompt !== "string") {
              res.writeHead(400, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ error: "prompt is required" }));
              return;
            }

            const child = spawn("claude", ["--print"], {
              shell: true,
              stdio: ["pipe", "pipe", "pipe"],
              timeout: 120_000,
            });

            let stdout = "";
            let stderr = "";
            let responded = false;

            const respond = (status, json) => {
              if (responded) return;
              responded = true;
              res.writeHead(status, { "Content-Type": "application/json" });
              res.end(JSON.stringify(json));
            };

            child.stdout.on("data", (d) => (stdout += d));
            child.stderr.on("data", (d) => (stderr += d));

            child.on("close", (code) => {
              if (code === 0) {
                respond(200, { text: stdout.trim() });
              } else {
                respond(500, {
                  error:
                    stderr.trim() || `claude exited with code ${code}`,
                });
              }
            });

            child.on("error", (err) => {
              respond(500, {
                error: `Failed to spawn claude CLI: ${err.message}`,
              });
            });

            child.stdin.end(prompt);
          } catch {
            res.writeHead(400, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: "Invalid JSON body" }));
          }
        });
      });
    },
  };
}

/**
 * Vite plugin: file extraction & URL fetch proxy.
 * - POST /api/extract-file  — extracts text from uploaded files (PDF, DOCX, TXT, JSON, etc.)
 * - POST /api/fetch-url     — fetches a web page and strips HTML to plain text
 */
function fileExtractProxy() {
  return {
    name: "file-extract-proxy",
    configureServer(server) {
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
    },
  };
}

export default defineConfig({
  plugins: [react(), claudeCliProxy(), fileExtractProxy()],
  base: "./",
});
