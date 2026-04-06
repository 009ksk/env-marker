"use strict";

const ruleCountEl = document.getElementById("rule-count");
const activeCountEl = document.getElementById("active-count");
const activeRulesEl = document.getElementById("active-rules");
const btnSettings = document.getElementById("btn-settings");

btnSettings.addEventListener("click", () => {
  chrome.runtime.openOptionsPage();
  window.close();
});

chrome.storage.sync.get({ rules: [] }, (data) => {
  const rules = data.rules;
  ruleCountEl.textContent = rules.length;

  // Get current tab URL to check active rules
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

    const matched = rules.filter((rule) => {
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
          return url.includes(".aws.amazon.com") || url.includes(".amazonaws.com");
        default:
          return false;
      }
    });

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
  });
});

function escapeHtml(str) {
  const d = document.createElement("span");
  d.textContent = str;
  return d.innerHTML;
}
