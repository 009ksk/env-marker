"use strict";

const ruleCountEl = document.getElementById("rule-count");
const activeCountEl = document.getElementById("active-count");
const activeRulesEl = document.getElementById("active-rules");
const btnSettings = document.getElementById("btn-settings");

// Quick register elements
const qrLabel = document.getElementById("qr-label");
const qrMatchType = document.getElementById("qr-match-type");
const qrMatchValue = document.getElementById("qr-match-value");
const qrMatchRole = document.getElementById("qr-match-role");
const qrRoleField = document.getElementById("qr-role-field");
const qrColorsEl = document.getElementById("qr-colors");
const qrPreview = document.getElementById("qr-preview");
const btnRegister = document.getElementById("btn-register");

btnSettings.addEventListener("click", () => {
  chrome.runtime.openOptionsPage();
  window.close();
});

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

let selectedColor = "#ef4444";

function autoTextColor(bgHex) {
  const r = parseInt(bgHex.slice(1, 3), 16) / 255;
  const g = parseInt(bgHex.slice(3, 5), 16) / 255;
  const b = parseInt(bgHex.slice(5, 7), 16) / 255;
  const [rs, gs, bs] = [r, g, b].map((c) =>
    c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
  );
  const lum = 0.2126 * rs + 0.7152 * gs + 0.0722 * bs;
  return lum > 0.4 ? "#111111" : "#ffffff";
}

// ── Render color swatches ──

function renderSwatches() {
  qrColorsEl.innerHTML = COLOR_PRESETS.map((p) =>
    `<button type="button" class="qr-color-swatch${p.hex === selectedColor ? " active" : ""}" data-color="${p.hex}" style="background:${p.hex}" title="${p.name}"></button>`
  ).join("");
}

qrColorsEl.addEventListener("click", (e) => {
  const swatch = e.target.closest(".qr-color-swatch");
  if (!swatch) return;
  selectedColor = swatch.dataset.color;
  qrColorsEl.querySelectorAll(".qr-color-swatch").forEach((s) => s.classList.remove("active"));
  swatch.classList.add("active");
  updatePreview();
});

// ── Preview ──

function updatePreview() {
  const label = qrLabel.value.trim() || "ラベル未設定";
  qrPreview.textContent = label;
  qrPreview.style.backgroundColor = selectedColor;
  qrPreview.style.color = autoTextColor(selectedColor);
  qrPreview.style.opacity = "0.8";
}

qrLabel.addEventListener("input", updatePreview);

// ── Match type change ──

qrMatchType.addEventListener("change", () => {
  qrRoleField.style.display = qrMatchType.value === "AWS_ACCOUNT_ROLE" ? "block" : "none";
});

// ── AWS detection (runs in the target tab) ──

function awsDetectFn() {
  function getAccountId() {
    const sels = [
      '[data-testid="aws-my-account-details"]',
      '[data-testid="account-detail-menu"]',
      '[data-testid="aws-account-id"]',
      "#nav-usernameMenu",
      '[data-testid="more-menu__awsc-nav-account-menu-button"]',
    ];
    for (const sel of sels) {
      const el = document.querySelector(sel);
      if (el) {
        const m = el.textContent.match(/(\d{4}-?\d{4}-?\d{4})/);
        if (m) return m[1].replace(/-/g, "");
      }
    }
    const candidates = document.querySelectorAll(
      '[class*="account"], [class*="Account"], [id*="account"], [id*="Account"]'
    );
    for (const el of candidates) {
      const m = el.textContent.match(/(\d{4}-?\d{4}-?\d{4})/);
      if (m) return m[1].replace(/-/g, "");
    }
    return null;
  }

  function getRoleName() {
    const sels = [
      '[data-testid="awsc-nav-account-menu-button"]',
      '[data-testid="more-menu__awsc-nav-account-menu-button"]',
      '[data-testid="aws-my-account-details"]',
      '[data-testid="account-detail-menu"]',
      "#nav-usernameMenu",
      '[data-testid="awsc-switch-role-display-name"]',
    ];
    for (const sel of sels) {
      const el = document.querySelector(sel);
      if (!el) continue;
      const text = el.textContent.trim().replace(/\s+/g, " ");
      const m0 = text.match(/\(\d{4}-?\d{4}-?\d{4}\)\s*([A-Za-z0-9_-]+)/);
      if (m0) return m0[1];
      const m1 = text.match(/([A-Za-z0-9_-]+)\s*\//);
      if (m1) return m1[1];
      const m2 = text.match(/([A-Za-z0-9_-]+)\s*@/);
      if (m2) return m2[1];
      const m3 = text.match(/role\/([^\s,/)"]+)/);
      if (m3) return m3[1];
    }
    return null;
  }

  return { accountId: getAccountId(), roleName: getRoleName() };
}

// ── Matching logic ──

function matchRules(rules, url, hostname, awsInfo) {
  return rules.filter((rule) => {
    const val = (rule.matchValue || "").trim();
    if (!val) return false;

    switch (rule.matchType) {
      case "URL_DOMAIN":
        return hostname === val || hostname.endsWith("." + val);
      case "URL_PREFIX":
        return url.startsWith(val);
      case "URL_CONTAINS":
        return url.includes(val);
      case "URL_REGEX":
      case "URL":
        try { return new RegExp(val).test(url); } catch { return false; }
      case "AWS_ACCOUNT":
        return awsInfo && awsInfo.accountId === val;
      case "AWS_ACCOUNT_ROLE": {
        if (!awsInfo || awsInfo.accountId !== val) return false;
        const roleVal = (rule.matchRole || "").trim();
        if (!roleVal || !awsInfo.roleName) return false;
        return awsInfo.roleName.includes(roleVal);
      }
      default:
        return false;
    }
  });
}

function renderMatched(matched) {
  activeCountEl.textContent = matched.length;
  if (matched.length === 0) {
    activeRulesEl.innerHTML = '<div class="empty-state">マッチするルールなし</div>';
  } else {
    activeRulesEl.innerHTML = matched
      .map(
        (r) =>
          `<span class="rule-chip"><span class="dot" style="background:${r.bgColor}"></span>${escapeHtml(r.label || "無名")}</span>`
      )
      .join("");
  }
}

function escapeHtml(str) {
  const d = document.createElement("span");
  d.textContent = str;
  return d.innerHTML;
}

// ── Quick Register ──

function generateId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

btnRegister.addEventListener("click", () => {
  const label = qrLabel.value.trim();
  const matchValue = qrMatchValue.value.trim();
  if (!label || !matchValue) return;

  const newRule = {
    id: generateId(),
    label,
    matchType: qrMatchType.value,
    matchValue,
    matchRole: qrMatchType.value === "AWS_ACCOUNT_ROLE" ? qrMatchRole.value.trim() : "",
    bgColor: selectedColor,
    textColor: autoTextColor(selectedColor),
    fontSize: 30,
    opacity: 0.8,
    padding: 20,
  };

  // Load defaults to use user's settings
  chrome.storage.sync.get({ rules: [], defaults: null }, (data) => {
    if (data.defaults) {
      newRule.fontSize = data.defaults.fontSize || 30;
      newRule.opacity = data.defaults.opacity || 0.8;
      newRule.padding = data.defaults.padding || 20;
    }
    const rules = data.rules;
    rules.push(newRule);
    chrome.storage.sync.set({ rules }, () => {
      btnRegister.textContent = "登録しました！";
      btnRegister.disabled = true;
      setTimeout(() => window.close(), 800);
    });
  });
});

// ── Init ──

renderSwatches();
updatePreview();

chrome.storage.sync.get({ rules: [] }, (data) => {
  const rules = data.rules;
  ruleCountEl.textContent = rules.length;

  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const tab = tabs[0];
    if (!tab?.url) {
      activeCountEl.textContent = "0";
      activeRulesEl.innerHTML = '<div class="empty-state">タブ情報を取得できません</div>';
      return;
    }

    const url = tab.url;
    let hostname;
    try { hostname = new URL(url).hostname; } catch { hostname = ""; }

    const isAws = url.includes(".aws.amazon.com") || url.includes(".amazonaws.com");

    // Pre-fill quick register
    if (isAws) {
      qrMatchType.value = "AWS_ACCOUNT";
    } else {
      qrMatchType.value = "URL_DOMAIN";
      qrMatchValue.value = hostname;
    }

    if (isAws && tab.id) {
      const awsInfoEl = document.getElementById("aws-info");
      const awsAccountIdEl = document.getElementById("aws-account-id");
      const awsRoleNameEl = document.getElementById("aws-role-name");
      awsInfoEl.style.display = "block";

      chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: awsDetectFn,
      }).then((results) => {
        const awsInfo = results?.[0]?.result || {};
        awsAccountIdEl.textContent = awsInfo.accountId || "未検出";
        awsRoleNameEl.textContent = awsInfo.roleName || "未検出";

        // Pre-fill AWS info into quick register
        if (awsInfo.accountId) {
          qrMatchValue.value = awsInfo.accountId;
        }
        if (awsInfo.roleName) {
          qrMatchRole.value = awsInfo.roleName;
        }

        const matched = matchRules(rules, url, hostname, awsInfo);
        renderMatched(matched);
      }).catch(() => {
        awsAccountIdEl.textContent = "取得失敗";
        awsRoleNameEl.textContent = "取得失敗";
        const matched = matchRules(rules, url, hostname, null);
        renderMatched(matched);
      });
    } else {
      const matched = matchRules(rules, url, hostname, null);
      renderMatched(matched);
    }
  });
});
