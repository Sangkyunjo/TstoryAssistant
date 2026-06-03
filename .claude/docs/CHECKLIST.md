# TstoryAssistant — Checklist

> Task status: `[ ]` pending · `[x]` completed · `[-]` skipped
> Phase status: `PENDING` · `IN PROGRESS` · `COMPLETED`

---

## Phase 1: Editing UX — `COMPLETED`

### High Priority

- [x] Add drag-and-drop (or up/down button) block reordering
- [x] Implement split-pane live HTML preview with real-time sync
- [x] Add undo/redo support for block add/remove/edit/reorder operations

### Normal Priority

- [x] Add duplicate-block button for quick content copying
- [x] Improve inline editing experience (auto-focus on new blocks, tab navigation)
- [x] Add keyboard shortcuts for block operations (Ctrl+Z undo, Ctrl+Y redo)

---

## Phase 2: Templates & Presets — `COMPLETED`

### High Priority

- [x] Design template JSON schema (blocks array + metadata)
- [x] Implement "Save as Template" — serialize current editor state
- [x] Implement "Load Template" — populate editor from saved template
- [x] Persist templates in localStorage with a management UI (list, rename, delete)

### Normal Priority

- [x] Add block-level presets (save/load individual styled blocks)
- [x] Import/export templates as JSON files for backup and sharing
- [x] Add built-in starter templates (tutorial post, review post, code walkthrough)

---

## Phase 3: Polish & Launch — `IN PROGRESS`

### High Priority

- [x] Multi-LLM provider support — user can choose OpenAI (GPT-4o), Claude (Sonnet), or Gemini (2.0 Flash) for AI review
- [x] API key management — stored in localStorage with password-masked input, auto-validation before requests
- [x] Dynamic category management — add, edit, remove categories with hierarchical parent/child support
- [x] Category persistence — auto-saved to localStorage, reset-to-defaults option
- [x] AI content generation from reference materials — upload PDF/Word/JSON/TXT or fetch web URLs, LLM generates blog content, parse markdown into editor blocks
- [x] Markdown paste import — paste (Ctrl+V) or open a `.md` file to auto-convert into editor blocks
- [x] Harden local Claude CLI proxy — retry transient Windows init failures (0xC0000142), `windowsHide`, `CLAUDE_CLI_PATH` override
- [ ] Test generated HTML rendering across multiple Tistory skins
- [ ] Ensure CSS in output doesn't conflict with common Tistory skin styles
- [ ] Final UX review and bug fixes

### Normal Priority

- [ ] Mobile-responsive editor layout
- [ ] Add usage guide / help section within the editor
- [ ] Performance optimization for posts with many blocks

---

## Ongoing

- [x] Keep CONTEXT.md updated with new decisions and rationale
- [ ] Review PLAN.md when scope changes occur
- [x] Update this checklist as tasks are completed or discovered
