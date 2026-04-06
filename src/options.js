"use strict";

const rulesContainer = document.getElementById("rules-container");
const ruleCountEl = document.getElementById("rule-count");
const btnAdd = document.getElementById("btn-add");
const btnExport = document.getElementById("btn-export");
const btnImport = document.getElementById("btn-import");
const fileImport = document.getElementById("file-import");
const toastEl = document.getElementById("toast");

// Settings elements
const settingsSection = document.getElementById("settings-section");
const settingsToggle = document.getElementById("settings-toggle");
const btnSaveDefaults = document.getElementById("btn-save-defaults");
const defaultBgColor = document.getElementById("default-bgColor");
const defaultFontSize = document.getElementById("default-fontSize");
const defaultOpacity = document.getElementById("default-opacity");
const defaultPadding = document.getElementById("default-padding");
const defaultMatchType = document.getElementById("default-matchType");

let rules = [];
let dirtySet = new Set();
let collapsedSet = new Set();

// ── Hard-coded fallback defaults ──

const BUILTIN_DEFAULTS = {
  bgColor: "#ef4444",
  fontSize: 30,
  opacity: 0.8,
  padding: 20,
  matchType: "URL_DOMAIN",
};

let userDefaults = { ...BUILTIN_DEFAULTS };

// ── Color Presets ──

const COLOR_PRESETS = [
  { hex: "#ef4444", name: "レッド" },
  { hex: "#f97316", name: "オレンジ" },
  { hex: "#eab308", name: "イエロー" },
  { hex: "#22c55e", name: "グリーン" },
  { hex: "#06b6d4", name: "シアン" },
  { hex: "#3b82f6", name: "ブルー" },
  { hex: "#8b5cf6", name: "パープル" },
  { hex: "#ec4899", name: "ピンク" },
  { hex: "#1e1e1e", name: "ブラック" },
  { hex: "#f5f5f5", name: "ホワイト" },
];

// ── Auto Text Color (WCAG relative luminance) ──

function hexToRgb(hex) {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return { r, g, b };
}

function relativeLuminance({ r, g, b }) {
  const [rs, gs, bs] = [r, g, b].map((c) => {
    c = c / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * rs + 0.7152 * gs + 0.0722 * bs;
}

function autoTextColor(bgHex) {
  const lum = relativeLuminance(hexToRgb(bgHex));
  return lum > 0.4 ? "#111111" : "#ffffff";
}

// ── Utility ──

function generateId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function showToast(message) {
  toastEl.textContent = message;
  toastEl.classList.add("show");
  setTimeout(() => toastEl.classList.remove("show"), 2000);
}

function saveAllRules(callback) {
  chrome.storage.sync.set({ rules }, callback);
}

function loadRules(callback) {
  chrome.storage.sync.get({ rules: [] }, (data) => {
    rules = data.rules;
    callback();
  });
}

function updateRuleCount() {
  ruleCountEl.innerHTML = rules.length
    ? `<strong>${rules.length}</strong> 件のルール`
    : "";
}

// ── Match Types ──

const MATCH_TYPES = {
  URL_DOMAIN:      { label: "ドメイン一致",           badge: "Domain",   placeholder: "例: prod.example.com" },
  URL_PREFIX:      { label: "前方一致",               badge: "Prefix",   placeholder: "例: https://prod.example.com/admin" },
  URL_CONTAINS:    { label: "部分一致",               badge: "Contains", placeholder: "例: example.com" },
  URL_REGEX:       { label: "正規表現",               badge: "Regex",    placeholder: "例: https?://prod\\.example\\.com/.*" },
  AWS_ACCOUNT:     { label: "AWSアカウントID",        badge: "AWS",      placeholder: "例: 123456789012" },
  AWS_ACCOUNT_ROLE:{ label: "AWSアカウント＋ロール",  badge: "AWS+Role", placeholder: "例: 123456789012" },
};

function createDefaultRule() {
  return {
    id: generateId(),
    label: "",
    matchType: userDefaults.matchType,
    matchValue: "",
    matchRole: "",
    bgColor: userDefaults.bgColor,
    textColor: autoTextColor(userDefaults.bgColor),
    fontSize: userDefaults.fontSize,
    opacity: userDefaults.opacity,
    padding: userDefaults.padding,
  };
}

// ── Defaults persistence ──

function loadDefaults(callback) {
  chrome.storage.sync.get({ defaults: null }, (data) => {
    if (data.defaults) {
      userDefaults = { ...BUILTIN_DEFAULTS, ...data.defaults };
    }
    // Populate settings UI
    defaultBgColor.value = userDefaults.bgColor;
    defaultFontSize.value = userDefaults.fontSize;
    defaultOpacity.value = userDefaults.opacity;
    defaultPadding.value = userDefaults.padding;
    defaultMatchType.value = userDefaults.matchType;
    if (callback) callback();
  });
}

function saveDefaults() {
  userDefaults.bgColor = defaultBgColor.value;
  userDefaults.fontSize = parseInt(defaultFontSize.value, 10) || BUILTIN_DEFAULTS.fontSize;
  userDefaults.opacity = parseFloat(defaultOpacity.value) || BUILTIN_DEFAULTS.opacity;
  userDefaults.padding = parseInt(defaultPadding.value, 10) || BUILTIN_DEFAULTS.padding;
  userDefaults.matchType = defaultMatchType.value;

  chrome.storage.sync.set({ defaults: userDefaults }, () => {
    showToast("デフォルト値を保存しました");
  });
}

// ── Render ──

function renderRules() {
  rulesContainer.innerHTML = "";
  if (rules.length === 0) {
    rulesContainer.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">
          <svg width="22" height="22" viewBox="0 0 22 22" fill="none">
            <path d="M11 5v12M5 11h12" stroke="#3f3f46" stroke-width="2" stroke-linecap="round"/>
          </svg>
        </div>
        <p>ルールがありません</p>
        <span class="hint">「ルール追加」ボタンで最初のルールを作成してください</span>
      </div>
    `;
  } else {
    rules.forEach((rule, index) => {
      rulesContainer.appendChild(createRuleCard(rule, index));
    });
  }
  updateRuleCount();
}

// ── Drag & Drop ──

let dragSourceIndex = null;
let dragFromHandle = false;

rulesContainer.addEventListener("mousedown", (e) => {
  dragFromHandle = !!e.target.closest(".drag-handle");
});

rulesContainer.addEventListener("dragstart", (e) => {
  const card = e.target.closest(".rule-card");
  if (!card || !dragFromHandle) {
    e.preventDefault();
    return;
  }
  dragSourceIndex = parseInt(card.dataset.ruleIndex, 10);
  card.classList.add("dragging");
  e.dataTransfer.effectAllowed = "move";
  e.dataTransfer.setData("text/plain", "");
});

rulesContainer.addEventListener("dragover", (e) => {
  e.preventDefault();
  e.dataTransfer.dropEffect = "move";
  const card = e.target.closest(".rule-card");
  if (!card || parseInt(card.dataset.ruleIndex, 10) === dragSourceIndex) return;
  // Clear previous indicators
  rulesContainer.querySelectorAll(".drag-over").forEach((el) => el.classList.remove("drag-over"));
  card.classList.add("drag-over");
});

rulesContainer.addEventListener("dragleave", (e) => {
  const card = e.target.closest(".rule-card");
  if (card) card.classList.remove("drag-over");
});

rulesContainer.addEventListener("drop", (e) => {
  e.preventDefault();
  rulesContainer.querySelectorAll(".drag-over, .dragging").forEach((el) => {
    el.classList.remove("drag-over", "dragging");
  });
  const card = e.target.closest(".rule-card");
  if (!card || dragSourceIndex === null) return;
  const targetIndex = parseInt(card.dataset.ruleIndex, 10);
  if (dragSourceIndex === targetIndex) return;

  // Reorder rules array
  const [moved] = rules.splice(dragSourceIndex, 1);
  rules.splice(targetIndex, 0, moved);
  dragSourceIndex = null;

  // Save and re-render
  saveAllRules(() => {
    renderRules();
    showToast("並び順を変更しました");
  });
});

rulesContainer.addEventListener("dragend", () => {
  dragSourceIndex = null;
  rulesContainer.querySelectorAll(".dragging, .drag-over").forEach((el) => {
    el.classList.remove("dragging", "drag-over");
  });
});

function buildPresetHtml(activeHex) {
  return COLOR_PRESETS.map((p) =>
    `<button type="button" class="color-swatch${p.hex === activeHex ? " active" : ""}" data-color="${p.hex}" style="background:${p.hex}" title="${p.name}"></button>`
  ).join("");
}

function createRuleCard(rule, index) {
  const card = document.createElement("div");
  card.className = "rule-card";
  // Default collapsed unless explicitly opened
  if (!collapsedSet.has("open:" + rule.id)) {
    card.classList.add("collapsed");
  }

  // Ensure textColor is auto-calculated
  rule.textColor = autoTextColor(rule.bgColor);

  const headerLabel = rule.label || `ルール ${index + 1}`;
  const mt = MATCH_TYPES[rule.matchType] || MATCH_TYPES.URL_DOMAIN;
  const matchBadge = mt.badge;

  card.setAttribute("draggable", "true");
  card.dataset.ruleIndex = index;

  card.innerHTML = `
    <div class="rule-header">
      <div class="rule-left">
        <div class="drag-handle" title="ドラッグで並べ替え">
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><circle cx="4" cy="2.5" r="1" fill="currentColor"/><circle cx="8" cy="2.5" r="1" fill="currentColor"/><circle cx="4" cy="6" r="1" fill="currentColor"/><circle cx="8" cy="6" r="1" fill="currentColor"/><circle cx="4" cy="9.5" r="1" fill="currentColor"/><circle cx="8" cy="9.5" r="1" fill="currentColor"/></svg>
        </div>
        <div class="rule-title">
          <svg class="chevron" viewBox="0 0 16 16" fill="none"><path d="M4 6l4 4 4-4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
          <span class="rule-index">${index + 1}</span>
          <span class="rule-name">${escapeHtml(headerLabel)}</span>
          <span class="match-badge">${matchBadge}</span>
        </div>
      </div>
      <div class="rule-actions">
        <button class="save btn-save">
          <span class="unsaved-dot"></span>
          <svg viewBox="0 0 16 16" fill="none"><path d="M12.7 3.3l-6.4 6.4L3.3 6.7" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
          保存
        </button>
        <button class="danger-ghost btn-delete" data-index="${index}">
          <svg viewBox="0 0 16 16" fill="none"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
          削除
        </button>
      </div>
    </div>
    <div class="rule-body">
      <div class="rule-grid">
        <div class="field">
          <label>ラベル</label>
          <input type="text" data-field="label" value="${escapeAttr(rule.label)}" placeholder="例: 本番環境">
        </div>
        <div class="field">
          <label>マッチタイプ</label>
          <select data-field="matchType">
            ` + Object.entries(MATCH_TYPES).map(([key, v]) =>
              `<option value="${key}" ${rule.matchType === key ? "selected" : ""}>${v.label}</option>`
            ).join("") + `
          </select>
        </div>
        <div class="field full-width">
          <label>マッチ値</label>
          <input type="text" data-field="matchValue" value="${escapeAttr(rule.matchValue)}"
            placeholder="${escapeAttr(mt.placeholder)}">
        </div>
        <div class="field full-width match-role-field" style="display:${rule.matchType === "AWS_ACCOUNT_ROLE" ? "block" : "none"}">
          <label>ロール名（部分一致）</label>
          <input type="text" data-field="matchRole" value="${escapeAttr(rule.matchRole || "")}"
            placeholder="例: stgRole">
        </div>
        <div class="field full-width">
          <label>背景色</label>
          <div class="color-presets"></div>
          <div class="color-row">
            <div class="field">
              <label>カスタム</label>
              <input type="color" data-field="bgColor" value="${rule.bgColor}">
            </div>
            <div class="field">
              <label>文字色（自動）</label>
              <div class="auto-text-color">
                <span class="color-chip"></span> <code class="text-color-hex"></code>
              </div>
            </div>
          </div>
        </div>
        <div class="full-width style-row">
          <div class="field">
            <label>文字サイズ (px)</label>
            <input type="number" data-field="fontSize" value="${rule.fontSize}" min="8" max="48">
          </div>
          <div class="field">
            <label>透過率 (0.1〜1.0)</label>
            <input type="number" data-field="opacity" value="${rule.opacity}" min="0.1" max="1.0" step="0.05">
          </div>
          <div class="field">
            <label>余白 (px)</label>
            <input type="number" data-field="padding" value="${rule.padding}" min="0" max="40">
          </div>
        </div>
        <div class="field full-width">
          <label>プレビュー</label>
          <div class="preview-bar"></div>
        </div>
      </div>
    </div>
  `;

  // Populate presets
  const presetsContainer = card.querySelector(".color-presets");
  presetsContainer.innerHTML = buildPresetHtml(rule.bgColor);

  updatePreview(card, rule);
  updateAutoTextIndicator(card, rule);

  const saveBtn = card.querySelector(".btn-save");

  if (dirtySet.has(rule.id)) {
    saveBtn.classList.add("has-changes");
  }

  // Event: toggle collapse (default is collapsed; track opened ones)
  card.querySelector(".rule-header").addEventListener("click", (e) => {
    if (e.target.closest(".btn-delete") || e.target.closest(".btn-save") || e.target.closest(".drag-handle")) return;
    card.classList.toggle("collapsed");
    if (card.classList.contains("collapsed")) {
      collapsedSet.delete("open:" + rule.id);
    } else {
      collapsedSet.add("open:" + rule.id);
    }
  });

  // Event: preset click
  presetsContainer.addEventListener("click", (e) => {
    const swatch = e.target.closest(".color-swatch");
    if (!swatch) return;
    const color = swatch.dataset.color;
    rule.bgColor = color;
    rule.textColor = autoTextColor(color);

    card.querySelector('[data-field="bgColor"]').value = color;

    presetsContainer.querySelectorAll(".color-swatch").forEach((s) => s.classList.remove("active"));
    swatch.classList.add("active");

    updatePreview(card, rule);
    updateAutoTextIndicator(card, rule);
    dirtySet.add(rule.id);
    saveBtn.classList.add("has-changes");
  });

  // Event: per-rule save
  saveBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    saveAllRules(() => {
      dirtySet.delete(rule.id);
      saveBtn.classList.remove("has-changes");
      showToast(`「${rule.label || "ルール " + (index + 1)}」を保存しました`);
    });
  });

  // Event: field changes
  card.querySelectorAll("input, select").forEach((el) => {
    el.addEventListener("input", () => {
      const field = el.dataset.field;
      let value = el.value;

      if (field === "fontSize" || field === "padding") {
        value = parseInt(value, 10) || 0;
      } else if (field === "opacity") {
        value = parseFloat(value) || 0.8;
      }

      rule[field] = value;

      if (field === "bgColor") {
        rule.textColor = autoTextColor(value);
        updateAutoTextIndicator(card, rule);
        presetsContainer.querySelectorAll(".color-swatch").forEach((s) => {
          s.classList.toggle("active", s.dataset.color === value);
        });
      }

      updatePreview(card, rule);
      dirtySet.add(rule.id);
      saveBtn.classList.add("has-changes");

      if (field === "label") {
        card.querySelector(".rule-name").textContent = value || `ルール ${index + 1}`;
      }

      if (field === "matchType") {
        const info = MATCH_TYPES[value] || MATCH_TYPES.URL_DOMAIN;
        card.querySelector(".match-badge").textContent = info.badge;
        card.querySelector('[data-field="matchValue"]').placeholder = info.placeholder;
        card.querySelector(".match-role-field").style.display = value === "AWS_ACCOUNT_ROLE" ? "block" : "none";
      }
    });
  });

  // Event: delete
  card.querySelector(".btn-delete").addEventListener("click", (e) => {
    e.stopPropagation();
    const name = rule.label || `ルール ${index + 1}`;
    if (!confirm(`「${name}」を削除しますか？`)) return;
    dirtySet.delete(rule.id);
    collapsedSet.delete("open:" + rule.id);
    rules.splice(index, 1);
    saveAllRules(() => {
      showToast("ルールを削除しました");
      renderRules();
    });
  });

  return card;
}

function updatePreview(card, rule) {
  const bar = card.querySelector(".preview-bar");

  bar.style.backgroundColor = rule.bgColor;
  bar.style.color = rule.textColor;
  bar.style.fontSize = rule.fontSize + "px";
  bar.style.padding = rule.padding + "px " + (rule.padding + 6) + "px";
  bar.style.opacity = rule.opacity;
  bar.textContent = rule.label || "ラベル未設定";
}

function updateAutoTextIndicator(card, rule) {
  const chip = card.querySelector(".auto-text-color .color-chip");
  const hex = card.querySelector(".auto-text-color .text-color-hex");
  if (chip) chip.style.backgroundColor = rule.textColor;
  if (hex) hex.textContent = rule.textColor;
}

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

function escapeAttr(str) {
  return str.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// ── Actions ──

btnAdd.addEventListener("click", () => {
  const newRule = createDefaultRule();
  rules.push(newRule);
  dirtySet.add(newRule.id);
  collapsedSet.add("open:" + newRule.id);
  renderRules();
  rulesContainer.lastElementChild?.scrollIntoView({ behavior: "smooth", block: "center" });
});

btnExport.addEventListener("click", () => {
  const blob = new Blob([JSON.stringify({ rules, defaults: userDefaults }, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "env-marker-settings.json";
  a.click();
  URL.revokeObjectURL(url);
  showToast("エクスポートしました");
});

btnImport.addEventListener("click", () => fileImport.click());

fileImport.addEventListener("change", (e) => {
  const file = e.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = (ev) => {
    try {
      const data = JSON.parse(ev.target.result);

      // ── Env-Marker native format ──
      if (!Array.isArray(data.rules)) {
        throw new Error("Invalid format");
      }
      rules = data.rules.map((r) => {
        const merged = { ...createDefaultRule(), ...r, id: r.id || generateId() };
        merged.textColor = autoTextColor(merged.bgColor);
        return merged;
      });
      // Import defaults if present
      if (data.defaults) {
        userDefaults = { ...BUILTIN_DEFAULTS, ...data.defaults };
        chrome.storage.sync.set({ defaults: userDefaults });
        defaultBgColor.value = userDefaults.bgColor;
        defaultFontSize.value = userDefaults.fontSize;
        defaultOpacity.value = userDefaults.opacity;
        defaultPadding.value = userDefaults.padding;
        defaultMatchType.value = userDefaults.matchType;
      }
      collapsedSet.clear();
      dirtySet.clear();
      // Save immediately so imported rules are persisted
      saveAllRules(() => {
        renderRules();
        showToast(`${rules.length} 件のルールをインポートしました`);
      });
    } catch {
      showToast("無効なJSONファイルです");
    }
  };
  reader.readAsText(file);
  fileImport.value = "";
});

// ── Settings toggle ──

settingsToggle.addEventListener("click", () => {
  settingsSection.classList.toggle("collapsed");
});

btnSaveDefaults.addEventListener("click", () => {
  saveDefaults();
});

// ── Warn on leave ──

window.addEventListener("beforeunload", (e) => {
  if (dirtySet.size > 0) {
    e.preventDefault();
    e.returnValue = "";
  }
});

// ── Init ──

loadDefaults(() => {
  loadRules(renderRules);
});
