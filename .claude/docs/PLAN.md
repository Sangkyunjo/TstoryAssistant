# TstoryAssistant

> Block-based HTML editor for composing and styling Korean blog posts on Tistory, with live preview and one-click HTML export.

---

## Goals

- Improve live preview and editing UX (drag-drop block reordering, inline editing, real-time preview sync)
- Build a template & preset system (save/load reusable post structures and block presets)
- AI-assisted content generation from reference materials (PDF, Word, web pages, JSON → LLM → editor blocks)

---

## Architecture / Technical Approach

### System Design

Single-file React component (`tistory-blog-assistant.jsx`) that runs as a client-side editor. The component manages a list of typed content blocks (text, heading, code, figure, table, math, callout, kbd) and renders them into styled HTML output compatible with Tistory's skin system.

Data flow:
1. User composes content via block editor UI — either manually or via AI content generation
2. (AI path) User uploads reference materials (PDF, DOCX, JSON, TXT, web URL) → server extracts text → combined with user prompt → sent to LLM → markdown response parsed into editor blocks via `parseMarkdownToBlocks()`
3. Blocks are stored as a React state array of typed objects
4. `generateHTML()` converts blocks + metadata into a styled HTML string
5. User copies the HTML and pastes it into Tistory's HTML editor

### Tech Stack

| Layer | Technology |
|-------|-----------|
| UI Framework | React (JSX, hooks) |
| Styling | Inline CSS-in-JS (generated `<style>` block in output) |
| Target Platform | Tistory blog (HTML paste) |
| Math Rendering | MathJax / KaTeX (LaTeX notation in output) |
| Fonts | Pretendard, JetBrains Mono, D2Coding |
| File Extraction | mammoth (DOCX), pdf-parse (PDF) — server-side via Vite middleware |
| Dev Server | Vite with custom middleware plugins for Claude CLI proxy, file extraction, URL fetch |

---

## Milestones / Phases

### Phase 1: Foundation

- Refactor block state management for drag-drop support
- Add block reordering via drag-and-drop (or up/down controls)
- Implement split-pane live preview that updates in real-time
- Add undo/redo support for block operations

### Phase 2: Templates & Presets

- Design template data format (JSON schema for block sequences + metadata)
- Implement "Save as Template" — serialize current blocks to a named template
- Implement "Load Template" — populate editor from saved template
- Add block-level presets (e.g., save a styled callout or code block for reuse)
- Persist templates in localStorage (or export/import as JSON files)

### Phase 3: Polish & Launch

- Multi-LLM provider support (OpenAI / Claude / Gemini) with user-selectable provider and API key settings
- Dynamic category management (add, edit, remove, hierarchical parent/child, localStorage persistence)
- AI content generation from reference materials (upload files / fetch URLs → LLM generates markdown → parse into editor blocks)
- Server-side file extraction endpoints (`/api/extract-file`, `/api/fetch-url`) via Vite dev server middleware
- Cross-browser testing of generated HTML within Tistory skins
- Keyboard shortcuts for common block operations
- Mobile-responsive editor layout
- Documentation and usage guide

---

## Constraints & Assumptions

- Generated HTML must render correctly inside Tistory's skin/template system (no external JS dependencies in output, CSS must be self-contained)
- Currently a single JSX file — may split into modules as complexity grows
- Korean-language UI is the primary interface

---

## Open Questions

- [x] ~~Should templates be stored in localStorage, IndexedDB, or exported as JSON files?~~ → localStorage with JSON import/export
- [x] ~~Should drag-drop use a library (e.g., dnd-kit) or a lightweight custom implementation?~~ → HTML5 native drag-and-drop
- [-] ~~Is there a need for Tistory API integration for direct publishing in the future?~~ → Tistory Open API is deprecated; not viable
