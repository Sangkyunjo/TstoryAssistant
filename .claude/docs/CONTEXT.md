# TstoryAssistant — Context & Decisions

---

## Decision Log

| Date | Decision | Rationale |
|------|----------|-----------|
| 2026-04-01 | Project initialized with structured docs | Track decisions and context across sessions |
| 2026-04-01 | Single JSX file architecture | Self-contained component, easy to embed and iterate on |
| 2026-04-01 | CSS embedded in generated HTML output | Tistory skins don't reliably support external stylesheets; inline `<style>` block ensures consistent rendering |
| 2026-04-01 | Block-based editor model | Each content element is a typed block object — enables reordering, templating, and per-block editing |
| 2026-04-01 | Use localStorage for template storage (not Tistory API) | Tistory deprecated their Open API; localStorage is self-contained with JSON import/export for portability |
| 2026-04-01 | HTML5 native drag-and-drop (no library) | Keeps the single-file architecture simple; no dnd-kit dependency needed for this use case |
| 2026-04-01 | Custom useHistory hook for undo/redo | Lightweight 50-entry history stack; avoids external state management libraries |
| 2026-04-01 | Split-pane layout on edit tab | Sticky right panel shows real-time preview alongside editor; toggleable for smaller screens |
| 2026-04-01 | 3 built-in starter templates | Tutorial, review/comparison, and code walkthrough templates included by default |
| 2026-04-01 | Multi-LLM provider support for AI review | Users choose between OpenAI, Claude, Gemini; API key stored in localStorage (`tistory-blog-llm-settings`); each provider has its own request builder and response parser |
| 2026-04-01 | Dynamic category management | Categories are user-editable and persisted in localStorage (`tistory-blog-categories`); supports hierarchical parent/child structure; replaces the old hardcoded `CATEGORIES` array |
| 2026-04-04 | AI content generation from reference materials | Users can upload files (PDF via pdf-parse, DOCX via mammoth, TXT/JSON/CSV) or fetch web URLs; extracted text is sent as context to LLM with user instructions; LLM output is parsed from markdown into editor blocks via `parseMarkdownToBlocks()`; server endpoints added to vite.config.js (`/api/extract-file`, `/api/fetch-url`) |
| 2026-04-04 | Server-side file extraction over client-side | PDF and DOCX require binary parsing libraries; server-side extraction via Vite dev server middleware avoids bundling heavy libraries into the client |
| 2026-04-04 | URL fetch restricted to http/https | `/api/fetch-url` validates protocol to prevent SSRF with non-HTTP schemes; dev-only server so internal network risk is acceptable |
| 2026-06-03 | Markdown paste import panel | New `MarkdownImportPanel` lets users paste (Ctrl+V) or open a `.md` file; text is auto-converted to editor blocks via the existing `parseMarkdownToBlocks()`; mirrors the HTML import panel's insert/replace UX |
| 2026-06-03 | Harden `claude --print` spawn against Windows init failures | `/api/review` failed with exit `3221225794` (0xC0000142 STATUS_DLL_INIT_FAILED) in some Windows consoles; `runClaudeCli()` now sets `windowsHide`, auto-retries transient init-failure codes (up to 3×), guards stdin EPIPE, and supports a `CLAUDE_CLI_PATH` env override (spawns the binary directly, no shell) |

---

## Related Materials / References

- Tistory blog platform (Korean blogging service by Kakao)
- Tistory skin system documentation for HTML/CSS compatibility constraints
- Tistory Open API: **DEPRECATED** — no longer available for publishing

---

## Environment & Setup Notes

### Development Environment

- Windows 10, React development
- JSX file — requires a React build environment or a tool that can render JSX directly

### Build & Run

```bash
# Depends on the hosting environment — currently a single JSX component
# Import into a React app or render via a compatible tool
```

---

## Key Dependencies

### Runtime

- `react` — UI framework (useState, useCallback, useRef, useEffect, useMemo hooks)
- `mammoth` — DOCX to plain text extraction (server-side, used by `/api/extract-file`)
- `pdf-parse` — PDF to plain text extraction (server-side, used by `/api/extract-file`)

### Storage

- `localStorage` — template persistence (key: `tistory-blog-templates`)
- `localStorage` — LLM provider & API key (key: `tistory-blog-llm-settings`)
- `localStorage` — user-managed categories (key: `tistory-blog-categories`)

### Supported Output Features

- MathJax/KaTeX — LaTeX math rendering (via `\[...\]` and `\(...\)` notation in output HTML)
- Pretendard font — Korean-optimized sans-serif
- JetBrains Mono / D2Coding — monospace fonts for code blocks

### Block Types

- **text** — paragraph content with inline markup (bold, italic, inline code)
- **heading2 / heading3** — section headings with styled borders
- **code** — syntax-highlighted code blocks (language selectable)
- **figure** — images with auto-numbered captions
- **table** — data tables with auto-numbered captions
- **math** — LaTeX equations (block or inline display)
- **callout** — tip/warning/info/danger alert boxes
- **kbd** — keyboard shortcut descriptions with styled `<kbd>` tags

### AI Review (LLM Providers)

- **OpenAI** — GPT-4o via `https://api.openai.com/v1/chat/completions`, `Authorization: Bearer` header
- **Claude** — Sonnet via `https://api.anthropic.com/v1/messages`, `x-api-key` + `anthropic-version` headers
- **Gemini** — 2.0 Flash via `https://generativelanguage.googleapis.com/v1beta/models/...`, API key as URL query param

> **Note:** Calling these APIs directly from the browser may encounter CORS restrictions (especially Claude). A lightweight proxy server may be needed for production use.
