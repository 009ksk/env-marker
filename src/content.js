"use strict";

(() => {
  const WIDGET_CONTAINER_ID = "env-marker-root";
  const POSITION_STORAGE_KEY = "env-marker-positions";

  let activeWidgets = new Map(); // ruleId -> host element

  // ── AWS Account ID Extraction ──

  function extractAwsAccountId() {
    // Method 1: data-testid attribute
    const accountEl = document.querySelector('[data-testid="aws-my-account-details"]');
    if (accountEl) {
      const match = accountEl.textContent.match(/(\d{4}-?\d{4}-?\d{4})/);
      if (match) return match[1].replace(/-/g, "");
    }

    // Method 2: Navigation menu account info
    const selectors = [
      '[data-testid="account-detail-menu"]',
      '[data-testid="aws-account-id"]',
      "#nav-usernameMenu",
      '[data-testid="more-menu__awsc-nav-account-menu-button"]',
    ];

    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (el) {
        const match = el.textContent.match(/(\d{4}-?\d{4}-?\d{4})/);
        if (match) return match[1].replace(/-/g, "");
      }
    }

    // Method 3: Broad search within known AWS console areas
    const candidates = document.querySelectorAll(
      '[class*="account"], [class*="Account"], [id*="account"], [id*="Account"]'
    );
    for (const el of candidates) {
      const match = el.textContent.match(/(\d{4}-?\d{4}-?\d{4})/);
      if (match) return match[1].replace(/-/g, "");
    }

    // Method 4: Search all text for 12-digit pattern near "Account" context
    const body = document.body?.innerText || "";
    const contextMatch = body.match(/(?:Account\s*(?:ID)?[:\s]*?)(\d{4}[- ]?\d{4}[- ]?\d{4})/i);
    if (contextMatch) return contextMatch[1].replace(/[- ]/g, "");

    return null;
  }

  // ── AWS Role Name Extraction ──

  function extractAwsRoleName() {
    // Method 1: Top-right account/role button text
    // AWS console shows "RoleName / AccountId" or "UserName @ AccountAlias"
    const navSelectors = [
      '[data-testid="awsc-nav-account-menu-button"]',
      '[data-testid="more-menu__awsc-nav-account-menu-button"]',
      '[data-testid="aws-my-account-details"]',
      '[data-testid="account-detail-menu"]',
      "#nav-usernameMenu",
    ];

    for (const sel of navSelectors) {
      const el = document.querySelector(sel);
      if (!el) continue;
      const text = el.textContent.trim().replace(/\s+/g, " ");

      // "AWSorg NAME (1234-5678-9012)RoleName/user@email" → "RoleName"
      const afterParenMatch = text.match(/\(\d{4}-?\d{4}-?\d{4}\)\s*([A-Za-z0-9_-]+)/);
      if (afterParenMatch) return afterParenMatch[1];

      // "RoleName/user@email" or "RoleName / AccountId"
      const slashMatch = text.match(/([A-Za-z0-9_-]+)\s*\//);
      if (slashMatch) return slashMatch[1];

      // "RoleName @ AccountAlias"
      const atMatch = text.match(/([A-Za-z0-9_-]+)\s*@/);
      if (atMatch) return atMatch[1];

      // ARN in text: "role/SomeRoleName"
      const arnMatch = text.match(/role\/([^\s,/]+)/);
      if (arnMatch) return arnMatch[1];
    }

    // Method 2: Switch Role display name banner
    const switchRoleBanner = document.querySelector('[data-testid="awsc-switch-role-display-name"]');
    if (switchRoleBanner) {
      const name = switchRoleBanner.textContent.trim();
      if (name) return name;
    }

    // Method 3: Org/account display area (top-right shows org name + role)
    // e.g. "AWsOrg TOMIGAYA-PRD (3123-2809-6018)"
    const allButtons = document.querySelectorAll("button, [role='button'], span[class*='nav']");
    for (const el of allButtons) {
      const text = el.textContent.trim();
      const arnInEl = text.match(/role\/([^\s,/)"]+)/);
      if (arnInEl) return arnInEl[1];
    }

    // Method 4: Check URL for role hints
    const urlMatch = location.href.match(/[?&]roleName=([^&]+)/);
    if (urlMatch) return decodeURIComponent(urlMatch[1]);

    // Method 5: Search for role ARN in page text
    const body = document.body?.innerText || "";
    const arnPattern = body.match(/arn:aws[^:]*:iam::\d{12}:role\/([^\s,\]"]+)/);
    if (arnPattern) return arnPattern[1];

    return null;
  }

  // ── Matching ──

  function findMatchingRules(rules) {
    const url = location.href;
    const matched = [];

    const isAwsConsole =
      location.hostname.endsWith(".aws.amazon.com") ||
      location.hostname.endsWith(".amazonaws.com");

    let awsAccountId = null;
    let awsRoleName = null;
    if (isAwsConsole) {
      awsAccountId = extractAwsAccountId();
      awsRoleName = extractAwsRoleName();
    }

    for (const rule of rules) {
      const val = (rule.matchValue || "").trim();
      if (!val) continue;

      switch (rule.matchType) {
        case "URL_DOMAIN":
          if (location.hostname === val || location.hostname.endsWith("." + val)) {
            matched.push(rule);
          }
          break;

        case "URL_PREFIX":
          if (url.startsWith(val)) {
            matched.push(rule);
          }
          break;

        case "URL_CONTAINS":
          if (url.includes(val)) {
            matched.push(rule);
          }
          break;

        case "URL_REGEX":
        case "URL": // backward compat
          try {
            if (new RegExp(val).test(url)) {
              matched.push(rule);
            }
          } catch {
            // Invalid regex, skip
          }
          break;

        case "AWS_ACCOUNT":
          if (awsAccountId && val === awsAccountId) {
            matched.push(rule);
          }
          break;

        case "AWS_ACCOUNT_ROLE": {
          const roleVal = (rule.matchRole || "").trim();
          if (awsAccountId && val === awsAccountId && roleVal && awsRoleName) {
            if (awsRoleName.includes(roleVal)) {
              matched.push(rule);
            }
          }
          break;
        }
      }
    }

    return matched;
  }

  // ── Position Persistence ──

  function loadPositions(callback) {
    chrome.storage.sync.get({ [POSITION_STORAGE_KEY]: {} }, (data) => {
      callback(data[POSITION_STORAGE_KEY]);
    });
  }

  function savePosition(ruleId, x, y) {
    chrome.storage.sync.get({ [POSITION_STORAGE_KEY]: {} }, (data) => {
      const positions = data[POSITION_STORAGE_KEY];
      positions[ruleId] = { x, y };
      chrome.storage.sync.set({ [POSITION_STORAGE_KEY]: positions });
    });
  }

  // ── Keep widget inside the visible viewport ──

  function clampWidget(host) {
    const rect = host.getBoundingClientRect();
    const maxX = Math.max(0, window.innerWidth - rect.width);
    const maxY = Math.max(0, window.innerHeight - rect.height);
    const x = Math.min(Math.max(0, host.offsetLeft), maxX);
    const y = Math.min(Math.max(0, host.offsetTop), maxY);
    host.style.left = x + "px";
    host.style.top = y + "px";
  }

  function clampAllWidgets() {
    for (const [, host] of activeWidgets) {
      clampWidget(host);
    }
  }

  // ── Auto Text Color ──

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

  // ── Widget Creation with Shadow DOM ──

  function createWidget(rule, initialPosition) {
    const host = document.createElement("div");
    host.id = `${WIDGET_CONTAINER_ID}-${rule.id}`;
    host.style.cssText = `
      position: fixed;
      z-index: 2147483647;
      left: ${initialPosition.x}px;
      top: ${initialPosition.y}px;
      cursor: grab;
      user-select: none;
      -webkit-user-select: none;
      pointer-events: auto;
    `;

    const shadow = host.attachShadow({ mode: "closed" });

    const opacity = rule.opacity ?? 0.85;
    const textColor = autoTextColor(rule.bgColor);

    // Shadow DOM styles
    const style = document.createElement("style");
    style.textContent = `
      :host {
        all: initial;
      }
      .env-marker-widget {
        box-sizing: border-box;
        width: max-content;
        max-width: calc(100vw - 16px);
        border-radius: 6px;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        font-weight: bold;
        white-space: normal;
        overflow-wrap: anywhere;
        word-break: break-word;
        box-shadow: 0 2px 8px rgba(0, 0, 0, 0.25);
        line-height: 1.4;
        background-color: ${rule.bgColor};
        color: ${textColor};
        font-size: ${rule.fontSize}px;
        padding: ${rule.padding}px ${rule.padding + 6}px;
        opacity: ${opacity};
      }
    `;

    const widget = document.createElement("div");
    widget.className = "env-marker-widget";
    widget.textContent = rule.label;

    shadow.appendChild(style);
    shadow.appendChild(widget);

    // ── Drag handling ──
    let isDragging = false;
    let offsetX = 0;
    let offsetY = 0;

    host.addEventListener("mousedown", (e) => {
      isDragging = true;
      offsetX = e.clientX - host.offsetLeft;
      offsetY = e.clientY - host.offsetTop;
      host.style.cursor = "grabbing";
      e.preventDefault();
    });

    document.addEventListener("mousemove", (e) => {
      if (!isDragging) return;

      let newX = e.clientX - offsetX;
      let newY = e.clientY - offsetY;

      // Constrain to viewport
      const rect = host.getBoundingClientRect();
      const maxX = window.innerWidth - rect.width;
      const maxY = window.innerHeight - rect.height;
      newX = Math.max(0, Math.min(newX, maxX));
      newY = Math.max(0, Math.min(newY, maxY));

      host.style.left = newX + "px";
      host.style.top = newY + "px";
    });

    document.addEventListener("mouseup", () => {
      if (!isDragging) return;
      isDragging = false;
      host.style.cursor = "grab";
      savePosition(rule.id, parseInt(host.style.left), parseInt(host.style.top));
    });

    document.body.appendChild(host);

    // Ensure the widget starts within the visible viewport, even when the
    // saved position came from a larger window or the label wrapped.
    clampWidget(host);
    requestAnimationFrame(() => clampWidget(host));

    return host;
  }

  function escapeHtml(str) {
    const div = document.createElement("span");
    div.textContent = str;
    return div.innerHTML;
  }

  // ── Remove stale widgets ──

  function removeAllWidgets() {
    for (const [, host] of activeWidgets) {
      host.remove();
    }
    activeWidgets.clear();
  }

  // ── Main evaluation ──

  function evaluate() {
    chrome.storage.sync.get({ rules: [] }, (data) => {
      const rules = data.rules;
      if (!rules.length) {
        removeAllWidgets();
        return;
      }

      const matched = findMatchingRules(rules);
      const matchedIds = new Set(matched.map((r) => r.id));

      // Remove widgets for rules that no longer match
      for (const [ruleId, host] of activeWidgets) {
        if (!matchedIds.has(ruleId)) {
          host.remove();
          activeWidgets.delete(ruleId);
        }
      }

      if (!matched.length) return;

      loadPositions((positions) => {
        let offsetIndex = 0;
        for (const rule of matched) {
          if (activeWidgets.has(rule.id)) continue; // Already shown

          const pos = positions[rule.id] || { x: 16, y: 16 + offsetIndex * 50 };
          const host = createWidget(rule, pos);
          activeWidgets.set(rule.id, host);
          offsetIndex++;
        }
      });
    });
  }

  // ── SPA Navigation & DOM Change Observer ──

  let lastUrl = location.href;
  let debounceTimer = null;

  function debouncedEvaluate() {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(evaluate, 500);
  }

  // Observe DOM mutations (for AWS SPA and dynamic content)
  const observer = new MutationObserver(() => {
    // Check URL change
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      debouncedEvaluate();
      return;
    }
    // Re-evaluate for AWS account ID appearing in DOM
    debouncedEvaluate();
  });

  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
  });

  // Also listen for History API navigation
  const originalPushState = history.pushState;
  history.pushState = function (...args) {
    originalPushState.apply(this, args);
    debouncedEvaluate();
  };

  const originalReplaceState = history.replaceState;
  history.replaceState = function (...args) {
    originalReplaceState.apply(this, args);
    debouncedEvaluate();
  };

  window.addEventListener("popstate", debouncedEvaluate);

  // Re-clamp widgets into view whenever the window/viewport changes size.
  let resizeRaf = null;
  window.addEventListener("resize", () => {
    if (resizeRaf) cancelAnimationFrame(resizeRaf);
    resizeRaf = requestAnimationFrame(clampAllWidgets);
  });

  // Listen for storage changes (settings updated from options page)
  chrome.storage.onChanged.addListener((changes) => {
    if (changes.rules) {
      removeAllWidgets();
      evaluate();
    }
  });

  // Respond to popup requests for AWS detection info
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.type === "getAwsInfo") {
      const isAws =
        location.hostname.endsWith(".aws.amazon.com") ||
        location.hostname.endsWith(".amazonaws.com");
      sendResponse({
        isAws,
        accountId: isAws ? extractAwsAccountId() : null,
        roleName: isAws ? extractAwsRoleName() : null,
      });
    }
  });

  // ── Initial run ──
  evaluate();
})();
