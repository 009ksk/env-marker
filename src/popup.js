"use strict";

const ruleCountEl = document.getElementById("rule-count");
const activeCountEl = document.getElementById("active-count");
const activeRulesEl = document.getElementById("active-rules");
const btnSettings = document.getElementById("btn-settings");

btnSettings.addEventListener("click", () => {
  chrome.runtime.openOptionsPage();
  window.close();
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

// ── Matching logic (same as content.js) ──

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

// ── Main ──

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

    if (isAws && tab.id) {
      // Fetch real AWS info from the page, then match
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

        const matched = matchRules(rules, url, hostname, awsInfo);
        renderMatched(matched);
      }).catch(() => {
        awsAccountIdEl.textContent = "取得失敗";
        awsRoleNameEl.textContent = "取得失敗";
        // Fallback: show all AWS rules as potentially active
        const matched = matchRules(rules, url, hostname, null);
        renderMatched(matched);
      });
    } else {
      // Non-AWS page: match immediately
      const matched = matchRules(rules, url, hostname, null);
      renderMatched(matched);
    }
  });
});
