import { useState, useCallback, useRef, useEffect, useMemo } from "react";

// ─── Undo/Redo History Hook ───
const MAX_HISTORY = 50;
function useHistory(initial) {
  const [history, setHistory] = useState([initial]);
  const [index, setIndex] = useState(0);

  const current = history[index];

  const push = useCallback((value) => {
    setHistory(prev => {
      const newHistory = prev.slice(0, index + 1);
      newHistory.push(typeof value === "function" ? value(prev[index]) : value);
      if (newHistory.length > MAX_HISTORY) newHistory.shift();
      return newHistory;
    });
    setIndex(prev => Math.min(prev + 1, MAX_HISTORY - 1));
  }, [index]);

  const undo = useCallback(() => {
    setIndex(prev => Math.max(prev - 1, 0));
  }, []);

  const redo = useCallback(() => {
    setIndex(prev => Math.min(prev + 1, history.length - 1));
  }, [history.length]);

  const canUndo = index > 0;
  const canRedo = index < history.length - 1;

  return { current, push, undo, redo, canUndo, canRedo, set: push };
}

// ─── Category Management ───
const DEFAULT_CATEGORIES = [
  { label: "Python 관련 정보", value: "프로그래밍/Python 관련 정보" },
  { label: "DB관련 정보", value: "프로그래밍/DB관련 정보" },
  { label: "DevOps & MLops 관련정보", value: "프로그래밍/DevOps & MLops 관련정보" },
  { label: "Excel 등 기타", value: "프로그래밍/Excel 등 기타" },
  { label: "블로그 작성 팁", value: "프로그래밍/블로그 작성 팁" },
  { label: "데이터 시각화", value: "프로그래밍/데이터 시각화" },
  { label: "Data & Research", value: "Data & Research" },
  { label: "Agentic AI 활용", value: "Agentic AI 활용" },
  { label: "금융", value: "금융" },
  { label: "유용한 정보", value: "유용한 정보" },
];

const CATEGORY_STORAGE_KEY = "tistory-blog-categories";

function loadCategories() {
  try {
    const stored = JSON.parse(localStorage.getItem(CATEGORY_STORAGE_KEY));
    return Array.isArray(stored) && stored.length > 0 ? stored : DEFAULT_CATEGORIES;
  } catch { return DEFAULT_CATEGORIES; }
}

function saveCategories(categories) {
  localStorage.setItem(CATEGORY_STORAGE_KEY, JSON.stringify(categories));
}

// ─── LLM Provider Configs ───
const LLM_PROVIDERS = {
  openai: {
    label: "OpenAI (GPT-4o)",
    buildRequest: (apiKey, prompt) => ({
      url: "https://api.openai.com/v1/chat/completions",
      options: {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: "gpt-4o",
          max_tokens: 1000,
          messages: [{ role: "user", content: prompt }],
        }),
      },
    }),
    parseResponse: (data) => {
      if (data.error) throw new Error(data.error.message || "OpenAI API 오류");
      return data.choices?.[0]?.message?.content || "";
    },
  },
  claude: {
    label: "Claude (Sonnet)",
    buildRequest: (apiKey, prompt) => ({
      url: "https://api.anthropic.com/v1/messages",
      options: {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model: "claude-sonnet-4-20250514",
          max_tokens: 1000,
          messages: [{ role: "user", content: prompt }],
        }),
      },
    }),
    parseResponse: (data) => {
      if (data.error) throw new Error(data.error.message || "Claude API 오류");
      return (data.content || []).map(c => c.text || "").join("\n");
    },
  },
  gemini: {
    label: "Gemini (2.0 Flash)",
    buildRequest: (apiKey, prompt) => ({
      url: `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${apiKey}`,
      options: {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { maxOutputTokens: 1000 },
        }),
      },
    }),
    parseResponse: (data) => {
      if (data.error) throw new Error(data.error.message || "Gemini API 오류");
      return data.candidates?.[0]?.content?.parts?.map(p => p.text || "").join("\n") || "";
    },
  },
};

const LLM_SETTINGS_KEY = "tistory-blog-llm-settings";

const BLOCK_TYPES = [
  { type: "text", label: "본문 텍스트", icon: "¶" },
  { type: "heading2", label: "제목 2 (H2)", icon: "H2" },
  { type: "heading3", label: "제목 3 (H3)", icon: "H3" },
  { type: "code", label: "코드 블록", icon: "</>" },
  { type: "figure", label: "Figure (이미지)", icon: "🖼" },
  { type: "table", label: "Table", icon: "⊞" },
  { type: "math", label: "수식 (LaTeX)", icon: "∑" },
  { type: "callout", label: "Callout/팁", icon: "💡" },
  { type: "kbd", label: "단축키 설명", icon: "⌨" },
];

const DEFAULT_BLOCK = (type) => {
  switch (type) {
    case "text": return { type, content: "" };
    case "heading2": return { type, content: "" };
    case "heading3": return { type, content: "" };
    case "code": return { type, content: "", language: "python" };
    case "figure": return { type, src: "", caption: "", alt: "" };
    case "table": return { type, headers: ["열1", "열2"], rows: [["", ""]], caption: "" };
    case "math": return { type, latex: "", display: "block" };
    case "callout": return { type, content: "", variant: "tip" };
    case "kbd": return { type, keys: "", description: "" };
    default: return { type: "text", content: "" };
  }
};

// ─── Utility: Parse inline kbd syntax: `Ctrl+Shift+P` → <kbd> tags
function parseKbd(text) {
  return text.replace(/`([^`]+)`/g, (_, inner) => {
    const keys = inner.split("+").map(k => `<kbd>${k.trim()}</kbd>`).join(" + ");
    return keys;
  });
}

// ─── Utility: Parse inline code: `code` → <code>
function parseInlineCode(text) {
  return text.replace(/`([^`]+)`/g, '<code class="inline-code">$1</code>');
}

// ─── Utility: Process text with bold, italic, inline code
function processInlineMarkup(text) {
  let result = text;
  result = result.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
  result = result.replace(/\*(.+?)\*/g, '<i>$1</i>');
  result = result.replace(/`([^`]+)`/g, '<code class="inline-code">$1</code>');
  return result;
}

// ─── HTML Generator ───
function generateHTML(meta, blocks) {
  let figureCount = 0;
  let tableCount = 0;

  const styles = `<style>
/* ── Base Typography ── */
.post-content { font-family: 'Pretendard', -apple-system, BlinkMacSystemFont, sans-serif; line-height: 1.8; color: #333; max-width: 760px; margin: 0 auto; }
.post-content h2 { font-size: 1.5em; font-weight: 700; color: #1a1a2e; margin: 2.2em 0 0.8em; padding-bottom: 0.3em; border-bottom: 2px solid #3a86ff; }
.post-content h3 { font-size: 1.25em; font-weight: 600; color: #2d3748; margin: 1.8em 0 0.6em; padding-left: 0.6em; border-left: 3px solid #3a86ff; }
.post-content p { margin: 0.8em 0; font-size: 1em; }

/* ── Code Block ── */
.post-content pre { background: #1e1e2e; color: #cdd6f4; border-radius: 8px; padding: 1.2em 1.4em; overflow-x: auto; font-family: 'JetBrains Mono', 'D2Coding', monospace; font-size: 0.9em; line-height: 1.6; margin: 1.2em 0; }
.post-content code.inline-code { background: #e8eaf6; color: #3949ab; padding: 0.15em 0.45em; border-radius: 4px; font-family: 'JetBrains Mono', 'D2Coding', monospace; font-size: 0.88em; }

/* ── Figure ── */
.post-content figure { margin: 1.8em 0; text-align: center; }
.post-content figure img { max-width: 100%; border-radius: 6px; box-shadow: 0 2px 12px rgba(0,0,0,0.08); }
.post-content figcaption { margin-top: 0.6em; font-size: 0.9em; color: #666; font-style: italic; }

/* ── Table ── */
.post-content table { width: 100%; border-collapse: collapse; margin: 1.2em 0; font-size: 0.95em; }
.post-content table caption { caption-side: bottom; margin-top: 0.5em; font-size: 0.88em; color: #666; font-style: italic; }
.post-content th { background: #3a86ff; color: #fff; padding: 0.7em 1em; text-align: left; font-weight: 600; }
.post-content td { padding: 0.6em 1em; border-bottom: 1px solid #e0e0e0; }
.post-content tr:nth-child(even) td { background: #f8f9ff; }

/* ── LaTeX ── */
.post-content .math-block { margin: 1.4em 0; text-align: center; overflow-x: auto; padding: 0.8em; background: #fafbff; border-radius: 6px; border: 1px solid #e8eaf6; }
.post-content .math-inline { display: inline; }

/* ── Keyboard Shortcut ── */
.post-content kbd { display: inline-block; background: linear-gradient(180deg, #f8f8f8 0%, #e8e8e8 100%); border: 1px solid #b4b4b4; border-radius: 4px; box-shadow: 0 1px 1px rgba(0,0,0,0.15), inset 0 1px 0 rgba(255,255,255,0.8); color: #333; font-family: 'JetBrains Mono', 'D2Coding', monospace; font-size: 0.85em; padding: 0.15em 0.5em; margin: 0 0.1em; min-width: 1.4em; text-align: center; vertical-align: baseline; line-height: 1.4; }
.kbd-combo { margin: 0.5em 0; }
.kbd-desc { color: #555; margin-left: 0.5em; }

/* ── Callout ── */
.post-content .callout { margin: 1.4em 0; padding: 1em 1.2em; border-radius: 8px; font-size: 0.95em; }
.post-content .callout-tip { background: #e8f5e9; border-left: 4px solid #4caf50; }
.post-content .callout-warning { background: #fff8e1; border-left: 4px solid #ff9800; }
.post-content .callout-info { background: #e3f2fd; border-left: 4px solid #2196f3; }
.post-content .callout-danger { background: #fce4ec; border-left: 4px solid #e53935; }

/* ── Navigation ── */
.post-nav { margin-top: 3em; padding-top: 1.5em; border-top: 1px solid #e0e0e0; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0.5em; font-size: 0.95em; }
.post-nav a { color: #3a86ff; text-decoration: none; }
.post-nav a:hover { text-decoration: underline; }
.post-toc-link { display: block; text-align: center; margin-top: 1.5em; font-size: 0.95em; }
.post-toc-link a { color: #3a86ff; text-decoration: none; }
</style>`;

  const blockHTML = blocks.map((block) => {
    switch (block.type) {
      case "heading2":
        return `<h2>${processInlineMarkup(block.content)}</h2>`;
      case "heading3":
        return `<h3>${processInlineMarkup(block.content)}</h3>`;
      case "text":
        return block.content.split("\n").filter(l => l.trim()).map(line =>
          `<p>${processInlineMarkup(line)}</p>`
        ).join("\n");
      case "code":
        return `<pre><code class="language-${block.language}">${block.content.replace(/</g, "&lt;").replace(/>/g, "&gt;")}</code></pre>`;
      case "figure":
        figureCount++;
        return `<figure>\n  <img src="${block.src}" alt="${block.alt || block.caption}" />\n  <figcaption>Figure ${figureCount}. ${block.caption}</figcaption>\n</figure>`;
      case "table":
        tableCount++;
        const ths = block.headers.map(h => `<th>${h}</th>`).join("");
        const trs = block.rows.map(row =>
          `  <tr>${row.map(cell => `<td>${processInlineMarkup(cell)}</td>`).join("")}</tr>`
        ).join("\n");
        const cap = block.caption ? `\n  <caption>Table ${tableCount}. ${block.caption}</caption>` : "";
        return `<table>\n  <thead><tr>${ths}</tr></thead>\n  <tbody>\n${trs}\n  </tbody>${cap}\n</table>`;
      case "math":
        if (block.display === "inline") {
          return `<span class="math-inline">\\(${block.latex}\\)</span>`;
        }
        return `<div class="math-block">\\[${block.latex}\\]</div>`;
      case "callout":
        const iconMap = { tip: "💡", warning: "⚠️", info: "ℹ️", danger: "🚨" };
        return `<div class="callout callout-${block.variant}">${iconMap[block.variant] || "💡"} ${processInlineMarkup(block.content)}</div>`;
      case "kbd":
        const kbdHTML = block.keys.split("+").map(k => `<kbd>${k.trim()}</kbd>`).join(" + ");
        return `<div class="kbd-combo">${kbdHTML}<span class="kbd-desc"> — ${block.description}</span></div>`;
      default:
        return "";
    }
  }).join("\n\n");

  // Navigation
  let navHTML = "";
  if (meta.prevLink || meta.nextLink) {
    const prev = meta.prevLink ? `<a href="${meta.prevLink}">◀ ${meta.prevTitle || "이전 글"}</a>` : "<span></span>";
    const next = meta.nextLink ? `<a href="${meta.nextLink}">${meta.nextTitle || "다음 글"} ▶</a>` : "<span></span>";
    navHTML = `\n<div class="post-nav">\n  ${prev}\n  ${next}\n</div>`;
  }

  let tocHTML = "";
  if (meta.tocLink) {
    tocHTML = `\n<div class="post-toc-link">📋 <a href="${meta.tocLink}">Table of Contents로 돌아가기</a></div>`;
  }

  return `${styles}\n<div class="post-content">\n${blockHTML}${navHTML}${tocHTML}\n</div>`;
}


// ─── Components ───

function MetaForm({ meta, setMeta, categories, onCategoriesChange }) {
  const [showCatManager, setShowCatManager] = useState(false);
  const [newCatLabel, setNewCatLabel] = useState("");
  const [newCatParent, setNewCatParent] = useState("");
  const [editingIdx, setEditingIdx] = useState(null);
  const [editLabel, setEditLabel] = useState("");
  const [editParent, setEditParent] = useState("");

  // Derive unique parent categories for the dropdown helper
  const parentOptions = useMemo(() => {
    const parents = new Set();
    categories.forEach(c => {
      const slash = c.value.indexOf("/");
      if (slash > 0) parents.add(c.value.substring(0, slash));
    });
    return [...parents].sort();
  }, [categories]);

  const addCategory = () => {
    const label = newCatLabel.trim();
    if (!label) return;
    const value = newCatParent.trim() ? `${newCatParent.trim()}/${label}` : label;
    if (categories.some(c => c.value === value)) return;
    onCategoriesChange([...categories, { label, value }]);
    setNewCatLabel("");
    setNewCatParent("");
  };

  const removeCategory = (idx) => {
    const next = categories.filter((_, i) => i !== idx);
    onCategoriesChange(next);
    // If the removed category was selected, switch to the first available
    if (categories[idx].value === meta.category && next.length > 0) {
      setMeta(p => ({ ...p, category: next[0].value }));
    }
  };

  const startEdit = (idx) => {
    const cat = categories[idx];
    const slash = cat.value.indexOf("/");
    setEditingIdx(idx);
    setEditLabel(cat.label);
    setEditParent(slash > 0 ? cat.value.substring(0, slash) : "");
  };

  const saveEdit = () => {
    if (editingIdx === null || !editLabel.trim()) return;
    const oldValue = categories[editingIdx].value;
    const newValue = editParent.trim() ? `${editParent.trim()}/${editLabel.trim()}` : editLabel.trim();
    const next = categories.map((c, i) =>
      i === editingIdx ? { label: editLabel.trim(), value: newValue } : c
    );
    onCategoriesChange(next);
    // Update meta if the edited category was selected
    if (meta.category === oldValue) {
      setMeta(p => ({ ...p, category: newValue }));
    }
    setEditingIdx(null);
  };

  const resetToDefaults = () => {
    if (!confirm("카테고리 목록을 기본값으로 초기화하시겠습니까?")) return;
    onCategoriesChange([...DEFAULT_CATEGORIES]);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
        <label style={labelStyle}>
          <span style={labelTextStyle}>글 제목</span>
          <input style={inputStyle} placeholder="예: [Pandas] explode" value={meta.title} onChange={e => setMeta(p => ({...p, title: e.target.value}))} />
        </label>
        <label style={labelStyle}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={labelTextStyle}>대분류 (카테고리)</span>
            <button onClick={() => setShowCatManager(s => !s)} style={{
              background: "none", border: "none", fontSize: "11px", color: "#3a86ff",
              cursor: "pointer", padding: 0, fontWeight: 500
            }}>
              {showCatManager ? "관리 닫기" : "카테고리 관리"}
            </button>
          </div>
          <select style={inputStyle} value={meta.category} onChange={e => setMeta(p => ({...p, category: e.target.value}))}>
            {categories.map(c => (
              <option key={c.value} value={c.value}>
                {c.value.includes("/") ? c.value : c.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* Category Manager */}
      {showCatManager && (
        <div style={{
          padding: "14px", background: "#f8f9ff", borderRadius: "8px",
          border: "1px solid #e8eaf6", display: "flex", flexDirection: "column", gap: "10px"
        }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ fontSize: "13px", fontWeight: 600, color: "#1a1a2e" }}>카테고리 관리</span>
            <button onClick={resetToDefaults} style={{
              background: "none", border: "1px solid #dde1e8", borderRadius: "5px",
              fontSize: "11px", color: "#888", cursor: "pointer", padding: "3px 8px"
            }}>
              기본값 초기화
            </button>
          </div>

          {/* Add new category */}
          <div style={{ display: "flex", gap: "6px", alignItems: "flex-end" }}>
            <label style={{ ...labelStyle, flex: "0 0 140px" }}>
              <span style={{ fontSize: "11px", color: "#888" }}>대분류 (상위)</span>
              <input
                list="parent-cat-list"
                style={{ ...inputStyle, fontSize: "13px", padding: "6px 8px" }}
                placeholder="예: 프로그래밍"
                value={newCatParent}
                onChange={e => setNewCatParent(e.target.value)}
              />
              <datalist id="parent-cat-list">
                {parentOptions.map(p => <option key={p} value={p} />)}
              </datalist>
            </label>
            <label style={{ ...labelStyle, flex: 1 }}>
              <span style={{ fontSize: "11px", color: "#888" }}>카테고리명</span>
              <input
                style={{ ...inputStyle, fontSize: "13px", padding: "6px 8px" }}
                placeholder="예: 새 카테고리"
                value={newCatLabel}
                onChange={e => setNewCatLabel(e.target.value)}
                onKeyDown={e => e.key === "Enter" && addCategory()}
              />
            </label>
            <button onClick={addCategory} disabled={!newCatLabel.trim()} style={{
              ...addBtnSmallStyle, whiteSpace: "nowrap", padding: "6px 14px",
              opacity: newCatLabel.trim() ? 1 : 0.4
            }}>
              + 추가
            </button>
          </div>
          {newCatParent.trim() && newCatLabel.trim() && (
            <p style={{ fontSize: "11px", color: "#999", margin: 0 }}>
              경로: <b>{newCatParent.trim()}/{newCatLabel.trim()}</b>
            </p>
          )}

          {/* Category list */}
          <div style={{ maxHeight: "200px", overflowY: "auto", display: "flex", flexDirection: "column", gap: "4px" }}>
            {categories.map((cat, idx) => (
              <div key={idx} style={{
                display: "flex", alignItems: "center", gap: "6px", padding: "5px 8px",
                background: "#fff", borderRadius: "6px", border: "1px solid #e8eaf6", fontSize: "13px"
              }}>
                {editingIdx === idx ? (
                  <>
                    <input
                      style={{ ...inputStyle, fontSize: "12px", padding: "3px 6px", width: "100px" }}
                      placeholder="대분류"
                      value={editParent}
                      onChange={e => setEditParent(e.target.value)}
                    />
                    <span style={{ color: "#ccc" }}>/</span>
                    <input
                      style={{ ...inputStyle, fontSize: "12px", padding: "3px 6px", flex: 1 }}
                      value={editLabel}
                      onChange={e => setEditLabel(e.target.value)}
                      onKeyDown={e => e.key === "Enter" && saveEdit()}
                      autoFocus
                    />
                    <button onClick={saveEdit} style={{ ...smallBtnStyle, color: "#4caf50", width: "24px", height: "24px", fontSize: "11px" }}>✓</button>
                    <button onClick={() => setEditingIdx(null)} style={{ ...smallBtnStyle, color: "#999", width: "24px", height: "24px", fontSize: "11px" }}>✕</button>
                  </>
                ) : (
                  <>
                    <span style={{ flex: 1, color: "#333" }}>{cat.value}</span>
                    <button onClick={() => startEdit(idx)} style={{ ...smallBtnStyle, width: "24px", height: "24px", fontSize: "11px" }} title="수정">✎</button>
                    <button onClick={() => removeCategory(idx)} style={{ ...smallBtnStyle, color: "#e53935", width: "24px", height: "24px", fontSize: "11px" }} title="삭제">✕</button>
                  </>
                )}
              </div>
            ))}
          </div>
          <p style={{ fontSize: "11px", color: "#999", margin: 0 }}>
            카테고리는 자동 저장됩니다. 티스토리 블로그에 카테고리를 추가/변경하면 여기서도 업데이트하세요.
          </p>
        </div>
      )}
      <label style={labelStyle}>
        <span style={labelTextStyle}>중분류 TOC 페이지 링크</span>
        <input style={inputStyle} placeholder="https://trillionver2.tistory.com/entry/Pandas-Table-of-Contents" value={meta.tocLink} onChange={e => setMeta(p => ({...p, tocLink: e.target.value}))} />
      </label>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
        <label style={labelStyle}>
          <span style={labelTextStyle}>이전 글 제목</span>
          <input style={inputStyle} placeholder="이전 글 제목" value={meta.prevTitle} onChange={e => setMeta(p => ({...p, prevTitle: e.target.value}))} />
        </label>
        <label style={labelStyle}>
          <span style={labelTextStyle}>이전 글 링크</span>
          <input style={inputStyle} placeholder="https://..." value={meta.prevLink} onChange={e => setMeta(p => ({...p, prevLink: e.target.value}))} />
        </label>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
        <label style={labelStyle}>
          <span style={labelTextStyle}>다음 글 제목</span>
          <input style={inputStyle} placeholder="다음 글 제목" value={meta.nextTitle} onChange={e => setMeta(p => ({...p, nextTitle: e.target.value}))} />
        </label>
        <label style={labelStyle}>
          <span style={labelTextStyle}>다음 글 링크</span>
          <input style={inputStyle} placeholder="https://..." value={meta.nextLink} onChange={e => setMeta(p => ({...p, nextLink: e.target.value}))} />
        </label>
      </div>
    </div>
  );
}

function BlockEditor({ block, index, onChange, onRemove, onMoveUp, onMoveDown, onDuplicate, totalBlocks, onDragStart, onDragOver, onDrop, isDragOver }) {
  const update = (key, value) => {
    onChange(index, { ...block, [key]: value });
  };

  const typeInfo = BLOCK_TYPES.find(b => b.type === block.type);

  const renderEditor = () => {
    switch (block.type) {
      case "heading2":
      case "heading3":
        return (
          <input style={inputStyle} placeholder={`${block.type === "heading2" ? "H2" : "H3"} 제목 입력...`} value={block.content} onChange={e => update("content", e.target.value)} />
        );
      case "text":
        return (
          <textarea style={{...textareaStyle, minHeight: "100px"}} placeholder="본문 텍스트 입력... (**굵게**, *기울임*, `인라인코드` 지원)" value={block.content} onChange={e => update("content", e.target.value)} />
        );
      case "code":
        return (
          <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            <select style={{...inputStyle, width: "160px"}} value={block.language} onChange={e => update("language", e.target.value)}>
              {["python", "javascript", "sql", "bash", "html", "css", "json", "yaml", "r", "java", "c", "cpp"].map(l => <option key={l} value={l}>{l}</option>)}
            </select>
            <textarea style={{...textareaStyle, minHeight: "140px", fontFamily: "'JetBrains Mono', 'D2Coding', monospace", fontSize: "13px"}} placeholder="코드 입력..." value={block.content} onChange={e => update("content", e.target.value)} />
          </div>
        );
      case "figure":
        return (
          <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            <input style={inputStyle} placeholder="이미지 URL 또는 경로" value={block.src} onChange={e => update("src", e.target.value)} />
            <input style={inputStyle} placeholder="캡션 (자동으로 Figure 번호 부여)" value={block.caption} onChange={e => update("caption", e.target.value)} />
            <input style={inputStyle} placeholder="Alt 텍스트 (접근성)" value={block.alt} onChange={e => update("alt", e.target.value)} />
          </div>
        );
      case "table":
        return <TableEditor block={block} update={update} />;
      case "math":
        return (
          <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
              <select style={{...inputStyle, width: "140px"}} value={block.display} onChange={e => update("display", e.target.value)}>
                <option value="block">블록 수식</option>
                <option value="inline">인라인 수식</option>
              </select>
            </div>
            <textarea style={{...textareaStyle, fontFamily: "'JetBrains Mono', monospace", fontSize: "13px"}} placeholder="LaTeX 수식 입력... (예: E = mc^{2})" value={block.latex} onChange={e => update("latex", e.target.value)} />
            <div style={{ fontSize: "12px", color: "#888", padding: "4px 0" }}>
              미리보기: {block.display === "block" ? `\\[${block.latex}\\]` : `\\(${block.latex}\\)`}
            </div>
          </div>
        );
      case "callout":
        return (
          <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            <select style={{...inputStyle, width: "140px"}} value={block.variant} onChange={e => update("variant", e.target.value)}>
              <option value="tip">💡 Tip</option>
              <option value="info">ℹ️ Info</option>
              <option value="warning">⚠️ Warning</option>
              <option value="danger">🚨 Danger</option>
            </select>
            <textarea style={textareaStyle} placeholder="팁/경고 내용..." value={block.content} onChange={e => update("content", e.target.value)} />
          </div>
        );
      case "kbd":
        return (
          <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            <input style={inputStyle} placeholder="키 조합 (예: Ctrl+Shift+P)" value={block.keys} onChange={e => update("keys", e.target.value)} />
            <input style={inputStyle} placeholder="설명 (예: 명령 팔레트 열기)" value={block.description} onChange={e => update("description", e.target.value)} />
            {block.keys && (
              <div style={{ fontSize: "13px", color: "#555", display: "flex", alignItems: "center", gap: "4px", flexWrap: "wrap" }}>
                미리보기: {block.keys.split("+").map((k, i) => (
                  <span key={i} style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
                    {i > 0 && <span>+</span>}
                    <span style={{ background: "linear-gradient(180deg, #f8f8f8, #e0e0e0)", border: "1px solid #b4b4b4", borderRadius: "4px", padding: "1px 6px", fontFamily: "monospace", fontSize: "12px", boxShadow: "0 1px 1px rgba(0,0,0,0.12)" }}>{k.trim()}</span>
                  </span>
                ))}
                <span style={{ marginLeft: "8px" }}>— {block.description}</span>
              </div>
            )}
          </div>
        );
      default: return null;
    }
  };

  return (
    <div
      draggable
      onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; onDragStart(index); }}
      onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = "move"; onDragOver(index); }}
      onDrop={(e) => { e.preventDefault(); onDrop(index); }}
      style={{
        border: isDragOver ? "2px dashed #3a86ff" : "1px solid #dde1e8",
        borderRadius: "10px", padding: "16px", background: isDragOver ? "#f0f4ff" : "#fff",
        position: "relative", transition: "border 0.15s, background 0.15s", cursor: "grab"
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px" }}>
        <span style={{ fontSize: "13px", fontWeight: 600, color: "#3a86ff", display: "flex", alignItems: "center", gap: "6px" }}>
          <span style={{ fontSize: "15px", cursor: "grab" }}>⠿</span>
          <span style={{ fontSize: "15px" }}>{typeInfo?.icon}</span> {typeInfo?.label} <span style={{ color: "#aaa", fontWeight: 400 }}>#{index + 1}</span>
        </span>
        <div style={{ display: "flex", gap: "4px" }}>
          <button onClick={() => onMoveUp(index)} disabled={index === 0} style={smallBtnStyle} title="위로 (Alt+↑)">↑</button>
          <button onClick={() => onMoveDown(index)} disabled={index === totalBlocks - 1} style={smallBtnStyle} title="아래로 (Alt+↓)">↓</button>
          <button onClick={() => onDuplicate(index)} style={{...smallBtnStyle, color: "#3a86ff"}} title="복제">⧉</button>
          <button onClick={() => onRemove(index)} style={{...smallBtnStyle, color: "#e53935"}} title="삭제 (Delete)">✕</button>
        </div>
      </div>
      {renderEditor()}
    </div>
  );
}

function TableEditor({ block, update }) {
  const addColumn = () => {
    update("headers", [...block.headers, `열${block.headers.length + 1}`]);
    update("rows", block.rows.map(r => [...r, ""]));
  };
  const removeColumn = (ci) => {
    if (block.headers.length <= 1) return;
    update("headers", block.headers.filter((_, i) => i !== ci));
    update("rows", block.rows.map(r => r.filter((_, i) => i !== ci)));
  };
  const addRow = () => update("rows", [...block.rows, block.headers.map(() => "")]);
  const removeRow = (ri) => {
    if (block.rows.length <= 1) return;
    update("rows", block.rows.filter((_, i) => i !== ri));
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
      <input style={inputStyle} placeholder="테이블 캡션 (자동 Table 번호 부여)" value={block.caption} onChange={e => update("caption", e.target.value)} />
      <div style={{ overflowX: "auto" }}>
        <table style={{ borderCollapse: "collapse", fontSize: "13px", width: "100%" }}>
          <thead>
            <tr>
              {block.headers.map((h, ci) => (
                <th key={ci} style={{ padding: "6px 8px", background: "#e8eaf6", border: "1px solid #ccc", position: "relative" }}>
                  <input style={{ border: "none", background: "transparent", fontWeight: 600, width: "100%", fontSize: "13px", textAlign: "center" }} value={h} onChange={e => { const nh = [...block.headers]; nh[ci] = e.target.value; update("headers", nh); }} />
                  <button onClick={() => removeColumn(ci)} style={{ position: "absolute", top: "-2px", right: "0px", background: "none", border: "none", color: "#e53935", cursor: "pointer", fontSize: "11px", padding: "0 2px" }}>✕</button>
                </th>
              ))}
              <th style={{ border: "none", width: "30px" }}></th>
            </tr>
          </thead>
          <tbody>
            {block.rows.map((row, ri) => (
              <tr key={ri}>
                {row.map((cell, ci) => (
                  <td key={ci} style={{ padding: "4px 6px", border: "1px solid #ddd" }}>
                    <input style={{ border: "none", width: "100%", fontSize: "13px" }} value={cell} onChange={e => { const nr = block.rows.map(r => [...r]); nr[ri][ci] = e.target.value; update("rows", nr); }} />
                  </td>
                ))}
                <td style={{ border: "none" }}>
                  <button onClick={() => removeRow(ri)} style={{ background: "none", border: "none", color: "#e53935", cursor: "pointer", fontSize: "12px" }}>✕</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div style={{ display: "flex", gap: "8px" }}>
        <button onClick={addColumn} style={addBtnSmallStyle}>+ 열 추가</button>
        <button onClick={addRow} style={addBtnSmallStyle}>+ 행 추가</button>
      </div>
    </div>
  );
}

function AIReviewPanel({ blocks, meta }) {
  const [review, setReview] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [showSettings, setShowSettings] = useState(false);

  // Load persisted LLM settings
  const [llmProvider, setLlmProvider] = useState(() => {
    try { return JSON.parse(localStorage.getItem(LLM_SETTINGS_KEY))?.provider || "openai"; }
    catch { return "openai"; }
  });
  const [apiKey, setApiKey] = useState(() => {
    try { return JSON.parse(localStorage.getItem(LLM_SETTINGS_KEY))?.apiKey || ""; }
    catch { return ""; }
  });

  // Persist settings on change
  useEffect(() => {
    localStorage.setItem(LLM_SETTINGS_KEY, JSON.stringify({ provider: llmProvider, apiKey }));
  }, [llmProvider, apiKey]);

  const runReview = async () => {
    if (!apiKey.trim()) {
      setError("API 키를 입력해주세요. 아래 설정에서 키를 등록할 수 있습니다.");
      setShowSettings(true);
      return;
    }

    setLoading(true);
    setError("");
    setReview("");

    const contentSummary = blocks.map((b) => {
      if (b.type === "text" || b.type === "heading2" || b.type === "heading3" || b.type === "callout") return `[${b.type}] ${b.content}`;
      if (b.type === "code") return `[code:${b.language}]\n${b.content}`;
      if (b.type === "math") return `[math] ${b.latex}`;
      if (b.type === "kbd") return `[kbd] ${b.keys} — ${b.description}`;
      if (b.type === "figure") return `[figure] ${b.caption}`;
      if (b.type === "table") return `[table] ${b.caption} | Headers: ${b.headers.join(",")}`;
      return `[${b.type}]`;
    }).join("\n\n");

    const prompt = `당신은 기술 블로그 편집자입니다. 아래 블로그 포스트 내용을 검토하고, 다음 항목에 대해 피드백을 제공해 주세요:

1. **내용 오류**: 코드 오류, 기술적 부정확성, 오타
2. **보충 필요**: 설명이 부족하거나 독자에게 혼란을 줄 수 있는 부분
3. **구조 개선**: 제목 계층, 글 흐름, 논리적 순서
4. **스타일**: 일관성, 가독성 개선점

제목: ${meta.title}
카테고리: ${meta.category}

--- 본문 ---
${contentSummary}
---

각 항목별로 구체적으로 피드백을 주세요. 문제가 없으면 "검토 완료: 특별한 이슈 없음"이라고 답해주세요. 한국어로 답변해주세요.`;

    const provider = LLM_PROVIDERS[llmProvider];

    try {
      const { url, options } = provider.buildRequest(apiKey, prompt);
      const response = await fetch(url, options);
      const data = await response.json();
      const text = provider.parseResponse(data);
      if (text) {
        setReview(text);
      } else {
        setError("API로부터 빈 응답을 받았습니다.");
      }
    } catch (err) {
      setError(`요청 실패: ${err.message}`);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{ background: "#fafbff", border: "1px solid #dde1e8", borderRadius: "10px", padding: "20px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
        <h3 style={{ margin: 0, fontSize: "15px", color: "#1a1a2e" }}>
          AI 콘텐츠 검토
          <span style={{ fontSize: "11px", fontWeight: 400, color: "#888", marginLeft: "8px" }}>
            ({LLM_PROVIDERS[llmProvider].label})
          </span>
        </h3>
        <div style={{ display: "flex", gap: "8px" }}>
          <button onClick={() => setShowSettings(s => !s)} style={{
            background: "none", border: "1px solid #dde1e8", borderRadius: "8px", padding: "8px 12px",
            cursor: "pointer", fontSize: "12px", color: "#555"
          }}>
            {showSettings ? "설정 닫기" : "LLM 설정"}
          </button>
          <button onClick={runReview} disabled={loading || blocks.length === 0} style={{
            background: loading ? "#ccc" : "linear-gradient(135deg, #3a86ff, #7b2ff7)",
            color: "#fff", border: "none", borderRadius: "8px", padding: "8px 20px",
            cursor: loading ? "not-allowed" : "pointer", fontWeight: 600, fontSize: "13px", transition: "all 0.2s"
          }}>
            {loading ? "검토 중..." : "검토 실행"}
          </button>
        </div>
      </div>

      {/* LLM Settings Panel */}
      {showSettings && (
        <div style={{
          marginBottom: "12px", padding: "14px", background: "#fff", borderRadius: "8px",
          border: "1px solid #e8eaf6", display: "flex", flexDirection: "column", gap: "10px"
        }}>
          <label style={labelStyle}>
            <span style={{ fontSize: "12px", fontWeight: 600, color: "#555" }}>LLM 제공자</span>
            <select
              style={inputStyle}
              value={llmProvider}
              onChange={e => setLlmProvider(e.target.value)}
            >
              {Object.entries(LLM_PROVIDERS).map(([key, cfg]) => (
                <option key={key} value={key}>{cfg.label}</option>
              ))}
            </select>
          </label>
          <label style={labelStyle}>
            <span style={{ fontSize: "12px", fontWeight: 600, color: "#555" }}>API Key</span>
            <input
              style={inputStyle}
              type="password"
              placeholder={`${LLM_PROVIDERS[llmProvider].label} API 키를 입력하세요`}
              value={apiKey}
              onChange={e => setApiKey(e.target.value)}
            />
          </label>
          <p style={{ fontSize: "11px", color: "#999", margin: 0 }}>
            API 키는 브라우저 localStorage에만 저장됩니다. 서버로 전송되지 않습니다.
          </p>
        </div>
      )}

      {error && <div style={{ color: "#e53935", fontSize: "13px", padding: "8px", background: "#fce4ec", borderRadius: "6px", marginBottom: "8px" }}>{error}</div>}
      {review && (
        <div style={{ fontSize: "14px", lineHeight: "1.7", whiteSpace: "pre-wrap", color: "#333", maxHeight: "400px", overflowY: "auto", padding: "12px", background: "#fff", borderRadius: "8px", border: "1px solid #e8eaf6" }}>
          {review}
        </div>
      )}
      {!review && !error && !loading && (
        <p style={{ fontSize: "13px", color: "#999", margin: 0 }}>콘텐츠 블록을 작성한 뒤 "검토 실행"을 눌러주세요. AI가 오류, 보충점, 구조 개선안을 제안합니다.</p>
      )}
    </div>
  );
}


// ─── Template Storage ───
const TEMPLATE_STORAGE_KEY = "tistory-blog-templates";

function loadTemplates() {
  try {
    return JSON.parse(localStorage.getItem(TEMPLATE_STORAGE_KEY) || "[]");
  } catch { return []; }
}

function saveTemplates(templates) {
  localStorage.setItem(TEMPLATE_STORAGE_KEY, JSON.stringify(templates));
}

// ─── Built-in Starter Templates ───
const BUILTIN_TEMPLATES = [
  {
    id: "__builtin_tutorial",
    name: "튜토리얼 포스트",
    builtIn: true,
    createdAt: "2026-04-01",
    meta: { title: "", category: "프로그래밍/Python 관련 정보", tocLink: "", prevTitle: "", prevLink: "", nextTitle: "", nextLink: "" },
    blocks: [
      { type: "heading2", content: "개요" },
      { type: "text", content: "이 포스트에서 다룰 내용을 간략히 소개합니다." },
      { type: "heading2", content: "환경 설정" },
      { type: "code", content: "pip install example-package", language: "bash" },
      { type: "heading2", content: "기본 사용법" },
      { type: "text", content: "기본적인 사용 방법을 설명합니다." },
      { type: "code", content: "# 예제 코드\nimport example", language: "python" },
      { type: "callout", content: "이 부분에서 자주 발생하는 실수에 대해 알려드립니다.", variant: "warning" },
      { type: "heading2", content: "정리" },
      { type: "text", content: "핵심 내용을 요약합니다." },
    ]
  },
  {
    id: "__builtin_review",
    name: "리뷰/비교 포스트",
    builtIn: true,
    createdAt: "2026-04-01",
    meta: { title: "", category: "프로그래밍/Python 관련 정보", tocLink: "", prevTitle: "", prevLink: "", nextTitle: "", nextLink: "" },
    blocks: [
      { type: "heading2", content: "소개" },
      { type: "text", content: "리뷰 대상에 대해 소개합니다." },
      { type: "heading2", content: "주요 특징" },
      { type: "table", headers: ["항목", "설명", "평가"], rows: [["기능 A", "", ""], ["기능 B", "", ""]], caption: "주요 특징 비교" },
      { type: "heading2", content: "장점" },
      { type: "callout", content: "핵심 장점을 정리합니다.", variant: "tip" },
      { type: "heading2", content: "단점 및 개선점" },
      { type: "callout", content: "아쉬운 점이나 주의할 사항을 정리합니다.", variant: "warning" },
      { type: "heading2", content: "결론" },
      { type: "text", content: "종합적인 평가와 추천 여부를 작성합니다." },
    ]
  },
  {
    id: "__builtin_code_walkthrough",
    name: "코드 워크스루",
    builtIn: true,
    createdAt: "2026-04-01",
    meta: { title: "", category: "프로그래밍/Python 관련 정보", tocLink: "", prevTitle: "", prevLink: "", nextTitle: "", nextLink: "" },
    blocks: [
      { type: "heading2", content: "문제 정의" },
      { type: "text", content: "해결하려는 문제를 설명합니다." },
      { type: "heading2", content: "접근 방식" },
      { type: "text", content: "문제 해결 전략을 설명합니다." },
      { type: "heading2", content: "구현" },
      { type: "heading3", content: "Step 1: 데이터 준비" },
      { type: "code", content: "# Step 1 코드", language: "python" },
      { type: "text", content: "코드 설명..." },
      { type: "heading3", content: "Step 2: 핵심 로직" },
      { type: "code", content: "# Step 2 코드", language: "python" },
      { type: "text", content: "코드 설명..." },
      { type: "heading2", content: "실행 결과" },
      { type: "figure", src: "", caption: "실행 결과 스크린샷", alt: "실행 결과" },
      { type: "heading2", content: "마무리" },
      { type: "callout", content: "전체 소스코드는 GitHub에서 확인할 수 있습니다.", variant: "info" },
    ]
  }
];

// ─── Main App ───
export default function TistoryBlogAssistant() {
  const [tab, setTab] = useState("edit"); // edit | preview | html | templates
  const [meta, setMeta] = useState({
    title: "", category: "프로그래밍/Python 관련 정보",
    tocLink: "", prevTitle: "", prevLink: "", nextTitle: "", nextLink: ""
  });

  // ── Category state (persisted in localStorage) ──
  const [categories, setCategoriesState] = useState(() => loadCategories());
  const setCategories = (next) => {
    setCategoriesState(next);
    saveCategories(next);
  };

  // ── Undo/Redo block history ──
  const { current: blocks, push: pushBlocks, undo, redo, canUndo, canRedo } = useHistory([]);
  const setBlocks = pushBlocks;

  // ── Drag-and-drop state ──
  const [dragIndex, setDragIndex] = useState(null);
  const [dragOverIndex, setDragOverIndex] = useState(null);

  // ── UI state ──
  const [showAddMenu, setShowAddMenu] = useState(false);
  const [copied, setCopied] = useState(false);
  const [showPreviewPane, setShowPreviewPane] = useState(true);
  const htmlOutputRef = useRef(null);
  const blocksEndRef = useRef(null);

  // ── Template state ──
  const [templates, setTemplatesState] = useState(() => loadTemplates());
  const [showTemplateModal, setShowTemplateModal] = useState(false);
  const [templateName, setTemplateName] = useState("");
  const [editingTemplateId, setEditingTemplateId] = useState(null);
  const [editingTemplateName, setEditingTemplateName] = useState("");

  const allTemplates = useMemo(() => [...BUILTIN_TEMPLATES, ...templates], [templates]);

  const setTemplates = (updater) => {
    setTemplatesState(prev => {
      const next = typeof updater === "function" ? updater(prev) : updater;
      saveTemplates(next);
      return next;
    });
  };

  // ── Block operations ──
  const addBlock = (type) => {
    setBlocks(prev => [...prev, DEFAULT_BLOCK(type)]);
    setShowAddMenu(false);
    setTimeout(() => blocksEndRef.current?.scrollIntoView({ behavior: "smooth" }), 100);
  };

  const updateBlock = (index, newBlock) => {
    setBlocks(prev => prev.map((b, i) => i === index ? newBlock : b));
  };

  const removeBlock = (index) => {
    setBlocks(prev => prev.filter((_, i) => i !== index));
  };

  const duplicateBlock = (index) => {
    setBlocks(prev => {
      const copy = JSON.parse(JSON.stringify(prev[index]));
      const arr = [...prev];
      arr.splice(index + 1, 0, copy);
      return arr;
    });
  };

  const moveBlock = (from, to) => {
    if (to < 0 || to >= blocks.length) return;
    setBlocks(prev => {
      const arr = [...prev];
      const [item] = arr.splice(from, 1);
      arr.splice(to, 0, item);
      return arr;
    });
  };

  // ── Drag-and-drop handlers ──
  const handleDragStart = (index) => setDragIndex(index);
  const handleDragOver = (index) => setDragOverIndex(index);
  const handleDrop = (dropIndex) => {
    if (dragIndex !== null && dragIndex !== dropIndex) {
      moveBlock(dragIndex, dropIndex);
    }
    setDragIndex(null);
    setDragOverIndex(null);
  };

  // ── Keyboard shortcuts ──
  useEffect(() => {
    const handler = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "z" && !e.shiftKey) {
        e.preventDefault(); undo();
      } else if ((e.ctrlKey || e.metaKey) && (e.key === "y" || (e.key === "z" && e.shiftKey))) {
        e.preventDefault(); redo();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [undo, redo]);

  const generatedHTML = generateHTML(meta, blocks);

  const copyHTML = () => {
    navigator.clipboard.writeText(generatedHTML).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  const exportJSON = () => {
    const data = JSON.stringify({ meta, blocks }, null, 2);
    const blob = new Blob([data], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${meta.title || "post"}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const importJSON = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const data = JSON.parse(ev.target.result);
        if (data.meta) setMeta(data.meta);
        if (data.blocks) setBlocks(data.blocks);
      } catch { alert("유효하지 않은 JSON 파일입니다."); }
    };
    reader.readAsText(file);
  };

  // ── Template operations ──
  const saveAsTemplate = () => {
    if (!templateName.trim()) return;
    const tmpl = {
      id: `tmpl_${Date.now()}`,
      name: templateName.trim(),
      createdAt: new Date().toISOString().slice(0, 10),
      meta: { ...meta },
      blocks: JSON.parse(JSON.stringify(blocks)),
    };
    setTemplates(prev => [...prev, tmpl]);
    setTemplateName("");
    setShowTemplateModal(false);
  };

  const loadTemplate = (tmpl) => {
    if (blocks.length > 0 && !confirm("현재 작업 중인 블록이 있습니다. 템플릿을 불러오면 현재 내용이 대체됩니다. 계속하시겠습니까?")) return;
    setMeta({ ...tmpl.meta });
    setBlocks([...tmpl.blocks.map(b => ({ ...b }))]);
    setTab("edit");
  };

  const deleteTemplate = (id) => {
    if (!confirm("이 템플릿을 삭제하시겠습니까?")) return;
    setTemplates(prev => prev.filter(t => t.id !== id));
  };

  const renameTemplate = (id) => {
    if (!editingTemplateName.trim()) return;
    setTemplates(prev => prev.map(t => t.id === id ? { ...t, name: editingTemplateName.trim() } : t));
    setEditingTemplateId(null);
    setEditingTemplateName("");
  };

  const exportTemplate = (tmpl) => {
    const data = JSON.stringify(tmpl, null, 2);
    const blob = new Blob([data], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `template-${tmpl.name}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const importTemplate = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const data = JSON.parse(ev.target.result);
        if (data.blocks && Array.isArray(data.blocks)) {
          const tmpl = {
            id: `tmpl_${Date.now()}`,
            name: data.name || file.name.replace(/\.json$/, ""),
            createdAt: new Date().toISOString().slice(0, 10),
            meta: data.meta || { title: "", category: "프로그래밍/Python 관련 정보", tocLink: "", prevTitle: "", prevLink: "", nextTitle: "", nextLink: "" },
            blocks: data.blocks,
          };
          setTemplates(prev => [...prev, tmpl]);
        } else { alert("유효하지 않은 템플릿 파일입니다."); }
      } catch { alert("유효하지 않은 JSON 파일입니다."); }
    };
    reader.readAsText(file);
    e.target.value = "";
  };

  return (
    <div style={{ fontFamily: "'Pretendard', -apple-system, BlinkMacSystemFont, sans-serif", minHeight: "100vh", background: "#f2f4f8", color: "#1a1a2e" }}>
      {/* Header */}
      <div style={{ background: "linear-gradient(135deg, #1a1a2e 0%, #16213e 100%)", padding: "20px 24px", borderBottom: "3px solid #3a86ff" }}>
        <div style={{ maxWidth: "1100px", margin: "0 auto", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px" }}>
          <div>
            <h1 style={{ margin: 0, fontSize: "20px", color: "#fff", fontWeight: 700, letterSpacing: "-0.5px" }}>
              <span style={{ color: "#3a86ff" }}>Dr.trillion</span> Blog Composer
            </h1>
            <p style={{ margin: "4px 0 0", fontSize: "12px", color: "#8892a4" }}>Tistory 블로그 글 작성 보조 도구</p>
          </div>
          <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
            <button onClick={undo} disabled={!canUndo} style={{ ...toolbarBtnStyle, opacity: canUndo ? 1 : 0.4 }} title="실행취소 (Ctrl+Z)">↩ 실행취소</button>
            <button onClick={redo} disabled={!canRedo} style={{ ...toolbarBtnStyle, opacity: canRedo ? 1 : 0.4 }} title="다시실행 (Ctrl+Y)">↪ 다시실행</button>
            <span style={{ width: "1px", height: "20px", background: "rgba(255,255,255,0.2)" }} />
            <label style={{ ...toolbarBtnStyle, cursor: "pointer" }}>
              📂 불러오기
              <input type="file" accept=".json" onChange={importJSON} style={{ display: "none" }} />
            </label>
            <button onClick={exportJSON} style={toolbarBtnStyle}>💾 저장</button>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div style={{ maxWidth: "1100px", margin: "0 auto", padding: "0 16px" }}>
        <div style={{ display: "flex", gap: "0", borderBottom: "2px solid #dde1e8", marginTop: "16px" }}>
          {[
            { key: "edit", label: "✏️ 편집" },
            { key: "preview", label: "👁 미리보기" },
            { key: "html", label: "</> HTML" },
            { key: "templates", label: "📑 템플릿" }
          ].map(t => (
            <button key={t.key} onClick={() => setTab(t.key)} style={{
              padding: "10px 24px", border: "none", background: tab === t.key ? "#fff" : "transparent",
              color: tab === t.key ? "#3a86ff" : "#888", fontWeight: tab === t.key ? 700 : 500,
              fontSize: "14px", cursor: "pointer", borderBottom: tab === t.key ? "2px solid #3a86ff" : "2px solid transparent",
              marginBottom: "-2px", borderRadius: "8px 8px 0 0", transition: "all 0.2s"
            }}>
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Content */}
      <div style={{ maxWidth: "1100px", margin: "0 auto", padding: "20px 16px 60px" }}>

        {/* ── EDIT TAB (Split-pane) ── */}
        {tab === "edit" && (
          <div style={{ display: "flex", gap: "20px" }}>
            {/* Left: Editor */}
            <div style={{ flex: showPreviewPane ? "0 0 55%" : "1 1 100%", display: "flex", flexDirection: "column", gap: "20px", minWidth: 0 }}>
              {/* Meta Section */}
              <div style={sectionStyle}>
                <h2 style={sectionTitleStyle}>📋 글 메타 정보</h2>
                <MetaForm meta={meta} setMeta={setMeta} categories={categories} onCategoriesChange={setCategories} />
              </div>

              {/* Content Blocks */}
              <div style={sectionStyle}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
                  <h2 style={{ ...sectionTitleStyle, margin: 0 }}>📝 콘텐츠 블록</h2>
                  <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                    <span style={{ fontSize: "12px", color: "#999" }}>{blocks.length}개 블록</span>
                    <button onClick={() => setShowPreviewPane(p => !p)} style={{ ...addBtnSmallStyle, fontSize: "11px" }}>
                      {showPreviewPane ? "◨ 미리보기 닫기" : "◧ 미리보기 열기"}
                    </button>
                  </div>
                </div>

                {blocks.length === 0 && (
                  <div style={{ textAlign: "center", padding: "40px 20px", color: "#aaa", fontSize: "14px" }}>
                    아래 버튼으로 콘텐츠 블록을 추가하세요
                  </div>
                )}

                <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}
                  onDragLeave={() => setDragOverIndex(null)}
                >
                  {blocks.map((block, i) => (
                    <BlockEditor
                      key={i} block={block} index={i}
                      onChange={updateBlock} onRemove={removeBlock}
                      onMoveUp={(idx) => moveBlock(idx, idx - 1)}
                      onMoveDown={(idx) => moveBlock(idx, idx + 1)}
                      onDuplicate={duplicateBlock}
                      totalBlocks={blocks.length}
                      onDragStart={handleDragStart}
                      onDragOver={handleDragOver}
                      onDrop={handleDrop}
                      isDragOver={dragOverIndex === i && dragIndex !== i}
                    />
                  ))}
                  <div ref={blocksEndRef} />
                </div>

                {/* Add Block */}
                <div style={{ marginTop: "16px", position: "relative" }}>
                  <button onClick={() => setShowAddMenu(!showAddMenu)} style={{
                    width: "100%", padding: "12px", border: "2px dashed #c5cae9", borderRadius: "10px",
                    background: showAddMenu ? "#e8eaf6" : "#fafbff", cursor: "pointer", fontSize: "14px",
                    color: "#3a86ff", fontWeight: 600, transition: "all 0.2s"
                  }}>
                    + 블록 추가
                  </button>
                  {showAddMenu && (
                    <div style={{
                      display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(140px, 1fr))", gap: "8px",
                      marginTop: "8px", padding: "12px", background: "#fff", borderRadius: "10px",
                      border: "1px solid #dde1e8", boxShadow: "0 4px 16px rgba(0,0,0,0.08)"
                    }}>
                      {BLOCK_TYPES.map(bt => (
                        <button key={bt.type} onClick={() => addBlock(bt.type)} style={{
                          padding: "10px 8px", border: "1px solid #e0e0e0", borderRadius: "8px",
                          background: "#fafbff", cursor: "pointer", fontSize: "13px", display: "flex",
                          alignItems: "center", gap: "6px", transition: "all 0.15s"
                        }}
                        onMouseEnter={e => { e.currentTarget.style.background = "#e8eaf6"; e.currentTarget.style.borderColor = "#3a86ff"; }}
                        onMouseLeave={e => { e.currentTarget.style.background = "#fafbff"; e.currentTarget.style.borderColor = "#e0e0e0"; }}
                        >
                          <span style={{ fontSize: "16px" }}>{bt.icon}</span>
                          <span style={{ fontWeight: 500 }}>{bt.label}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* AI Review */}
              <AIReviewPanel blocks={blocks} meta={meta} />
            </div>

            {/* Right: Live Preview Pane */}
            {showPreviewPane && (
              <div style={{ flex: "0 0 43%", position: "sticky", top: "20px", alignSelf: "flex-start", maxHeight: "calc(100vh - 140px)", overflowY: "auto" }}>
                <div style={{ ...sectionStyle, fontSize: "14px" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
                    <h2 style={{ ...sectionTitleStyle, margin: 0, fontSize: "14px" }}>👁 실시간 미리보기</h2>
                  </div>
                  <h1 style={{ fontSize: "1.4em", fontWeight: 700, color: "#1a1a2e", margin: "0 0 0.8em" }}>{meta.title || "제목 없음"}</h1>
                  <div dangerouslySetInnerHTML={{ __html: generatedHTML }} />
                </div>
              </div>
            )}
          </div>
        )}

        {/* ── PREVIEW TAB ── */}
        {tab === "preview" && (
          <div style={sectionStyle}>
            <div style={{ marginBottom: "16px", padding: "12px 16px", background: "#e8eaf6", borderRadius: "8px", fontSize: "12px", color: "#555" }}>
              <strong>카테고리:</strong> {meta.category} &nbsp;|&nbsp; <strong>제목:</strong> {meta.title || "(미입력)"}
            </div>
            <h1 style={{ fontSize: "1.6em", fontWeight: 700, color: "#1a1a2e", margin: "0 0 1em" }}>{meta.title || "제목 없음"}</h1>
            <div dangerouslySetInnerHTML={{ __html: generatedHTML }} />
          </div>
        )}

        {/* ── HTML TAB ── */}
        {tab === "html" && (
          <div style={sectionStyle}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
              <h2 style={{ ...sectionTitleStyle, margin: 0 }}>생성된 HTML 코드</h2>
              <button onClick={copyHTML} style={{
                background: copied ? "#4caf50" : "linear-gradient(135deg, #3a86ff, #7b2ff7)",
                color: "#fff", border: "none", borderRadius: "8px", padding: "8px 20px",
                cursor: "pointer", fontWeight: 600, fontSize: "13px", transition: "all 0.2s"
              }}>
                {copied ? "✓ 복사됨" : "📋 HTML 복사"}
              </button>
            </div>
            <p style={{ fontSize: "13px", color: "#888", margin: "0 0 12px" }}>
              아래 코드를 티스토리 에디터의 HTML 모드에 붙여넣으세요.
            </p>
            <pre ref={htmlOutputRef} style={{
              background: "#1e1e2e", color: "#cdd6f4", borderRadius: "10px", padding: "20px",
              overflow: "auto", maxHeight: "600px", fontSize: "13px", lineHeight: "1.6",
              fontFamily: "'JetBrains Mono', 'D2Coding', monospace", whiteSpace: "pre-wrap", wordBreak: "break-all"
            }}>
              {generatedHTML}
            </pre>
          </div>
        )}

        {/* ── TEMPLATES TAB ── */}
        {tab === "templates" && (
          <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
            {/* Save current as template */}
            <div style={sectionStyle}>
              <h2 style={sectionTitleStyle}>💾 현재 글을 템플릿으로 저장</h2>
              <div style={{ display: "flex", gap: "8px" }}>
                <input
                  style={{ ...inputStyle, flex: 1 }}
                  placeholder="템플릿 이름 (예: Python 튜토리얼)"
                  value={templateName}
                  onChange={e => setTemplateName(e.target.value)}
                  onKeyDown={e => e.key === "Enter" && saveAsTemplate()}
                />
                <button onClick={saveAsTemplate} disabled={!templateName.trim() || blocks.length === 0} style={{
                  background: templateName.trim() && blocks.length > 0 ? "linear-gradient(135deg, #3a86ff, #7b2ff7)" : "#ccc",
                  color: "#fff", border: "none", borderRadius: "8px", padding: "8px 20px",
                  cursor: templateName.trim() && blocks.length > 0 ? "pointer" : "not-allowed",
                  fontWeight: 600, fontSize: "13px", whiteSpace: "nowrap"
                }}>
                  저장
                </button>
              </div>
              {blocks.length === 0 && <p style={{ fontSize: "12px", color: "#999", margin: "8px 0 0" }}>블록을 추가한 후 저장할 수 있습니다.</p>}
            </div>

            {/* Import template */}
            <div style={sectionStyle}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "16px" }}>
                <h2 style={{ ...sectionTitleStyle, margin: 0 }}>📑 저장된 템플릿</h2>
                <label style={{ ...addBtnSmallStyle, cursor: "pointer" }}>
                  📥 JSON 가져오기
                  <input type="file" accept=".json" onChange={importTemplate} style={{ display: "none" }} />
                </label>
              </div>

              {allTemplates.length === 0 && (
                <p style={{ textAlign: "center", color: "#aaa", padding: "20px", fontSize: "14px" }}>저장된 템플릿이 없습니다.</p>
              )}

              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))", gap: "12px" }}>
                {allTemplates.map(tmpl => (
                  <div key={tmpl.id} style={{
                    border: "1px solid #dde1e8", borderRadius: "10px", padding: "16px",
                    background: tmpl.builtIn ? "#fafbff" : "#fff", transition: "box-shadow 0.2s",
                    display: "flex", flexDirection: "column", gap: "8px"
                  }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                      {editingTemplateId === tmpl.id ? (
                        <div style={{ display: "flex", gap: "4px", flex: 1 }}>
                          <input style={{ ...inputStyle, fontSize: "13px", padding: "4px 8px" }} value={editingTemplateName} onChange={e => setEditingTemplateName(e.target.value)} onKeyDown={e => e.key === "Enter" && renameTemplate(tmpl.id)} autoFocus />
                          <button onClick={() => renameTemplate(tmpl.id)} style={{ ...smallBtnStyle, color: "#4caf50" }}>✓</button>
                          <button onClick={() => setEditingTemplateId(null)} style={{ ...smallBtnStyle, color: "#999" }}>✕</button>
                        </div>
                      ) : (
                        <span style={{ fontWeight: 600, fontSize: "14px", color: "#1a1a2e" }}>
                          {tmpl.builtIn && <span style={{ fontSize: "10px", background: "#e8eaf6", color: "#3a86ff", padding: "2px 6px", borderRadius: "4px", marginRight: "6px", fontWeight: 500 }}>기본</span>}
                          {tmpl.name}
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: "12px", color: "#888" }}>
                      {tmpl.blocks.length}개 블록 · {tmpl.createdAt}
                    </div>
                    <div style={{ fontSize: "11px", color: "#aaa", display: "flex", flexWrap: "wrap", gap: "4px" }}>
                      {tmpl.blocks.slice(0, 5).map((b, i) => {
                        const info = BLOCK_TYPES.find(bt => bt.type === b.type);
                        return <span key={i} style={{ background: "#f0f0f0", padding: "1px 6px", borderRadius: "3px" }}>{info?.icon} {info?.label}</span>;
                      })}
                      {tmpl.blocks.length > 5 && <span style={{ background: "#f0f0f0", padding: "1px 6px", borderRadius: "3px" }}>+{tmpl.blocks.length - 5}</span>}
                    </div>
                    <div style={{ display: "flex", gap: "6px", marginTop: "4px" }}>
                      <button onClick={() => loadTemplate(tmpl)} style={{ ...addBtnSmallStyle, flex: 1 }}>불러오기</button>
                      <button onClick={() => exportTemplate(tmpl)} style={{ ...addBtnSmallStyle, background: "#e3f2fd", color: "#2196f3" }}>내보내기</button>
                      {!tmpl.builtIn && (
                        <>
                          <button onClick={() => { setEditingTemplateId(tmpl.id); setEditingTemplateName(tmpl.name); }} style={{ ...addBtnSmallStyle, background: "#fff8e1", color: "#ff9800" }}>이름변경</button>
                          <button onClick={() => deleteTemplate(tmpl.id)} style={{ ...addBtnSmallStyle, background: "#fce4ec", color: "#e53935" }}>삭제</button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Shared Styles ───
const labelStyle = { display: "flex", flexDirection: "column", gap: "4px" };
const labelTextStyle = { fontSize: "12px", fontWeight: 600, color: "#555" };
const inputStyle = {
  padding: "9px 12px", border: "1px solid #dde1e8", borderRadius: "7px", fontSize: "14px",
  background: "#fff", outline: "none", transition: "border 0.2s", width: "100%", boxSizing: "border-box"
};
const textareaStyle = {
  ...inputStyle, resize: "vertical", minHeight: "70px", lineHeight: "1.6"
};
const smallBtnStyle = {
  background: "none", border: "1px solid #dde1e8", borderRadius: "5px", width: "28px", height: "28px",
  cursor: "pointer", fontSize: "13px", display: "flex", alignItems: "center", justifyContent: "center", color: "#555"
};
const addBtnSmallStyle = {
  background: "#e8eaf6", border: "none", borderRadius: "6px", padding: "6px 12px",
  cursor: "pointer", fontSize: "12px", fontWeight: 600, color: "#3a86ff"
};
const sectionStyle = {
  background: "#fff", borderRadius: "12px", padding: "24px",
  border: "1px solid #dde1e8", boxShadow: "0 1px 4px rgba(0,0,0,0.04)"
};
const sectionTitleStyle = {
  fontSize: "16px", fontWeight: 700, color: "#1a1a2e", marginBottom: "16px", marginTop: 0
};
const toolbarBtnStyle = {
  background: "rgba(255,255,255,0.1)", border: "1px solid rgba(255,255,255,0.2)", borderRadius: "7px",
  padding: "7px 14px", color: "#cdd6f4", fontSize: "12px", fontWeight: 500, cursor: "pointer"
};
