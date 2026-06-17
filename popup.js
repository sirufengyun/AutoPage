/**
 * AutoPage - Popup Script (v3)
 */

document.addEventListener('DOMContentLoaded', async () => {
  const statusBadge = document.getElementById('status-badge');
  const loadedCount = document.getElementById('loaded-count');
  const nextUrlEl = document.getElementById('next-url');
  const toggleBtn = document.getElementById('toggle-btn');
  const resetBtn = document.getElementById('reset-btn');
  const loadNextBtn = document.getElementById('load-next-btn');
  const preloadInput = document.getElementById('preload-input');
  const thresholdInput = document.getElementById('threshold-input');
  const fillInput = document.getElementById('fill-input');
  const maxInput = document.getElementById('max-input');

  // 应用 i18n 翻译
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n');
    const msg = chrome.i18n.getMessage(key);
    if (msg) el.textContent = msg;
  });

  async function getCurrentTab() {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    return tab;
  }

  function isValidWebPage(url) {
    if (!url) return false;
    return url.startsWith('http://') || url.startsWith('https://');
  }

  async function sendMessage(action, data = {}) {
    try {
      const tab = await getCurrentTab();
      if (!tab || !tab.id) return null;
      if (!isValidWebPage(tab.url)) return { error: 'invalid_page' };
      return await chrome.tabs.sendMessage(tab.id, { action, ...data });
    } catch (e) {
      return { error: e.message };
    }
  }

  function updateUI(status) {
    if (!status) return;
    const enabled = status.enabled;
    statusBadge.textContent = chrome.i18n.getMessage(enabled ? 'statusEnabled' : 'statusDisabled');
    statusBadge.className = 'status-badge ' + (enabled ? 'enabled' : 'disabled');
    toggleBtn.textContent = chrome.i18n.getMessage(enabled ? 'disableBtn' : 'enableBtn');
    toggleBtn.className = 'toggle-btn ' + (enabled ? 'disable' : 'enable');
    loadedCount.textContent = status.loadedCount || 0;
    if (status.nextUrl) {
      try {
        const u = new URL(status.nextUrl);
        nextUrlEl.textContent = u.pathname.length > 40 ? u.host + '/…' : u.host + u.pathname;
        nextUrlEl.title = status.nextUrl;
      } catch (e) {
        nextUrlEl.textContent = status.nextUrl.slice(0, 40);
      }
    } else {
      nextUrlEl.textContent = chrome.i18n.getMessage('none');
    }
  }

  async function loadSettings() {
    try {
      const cfg = await chrome.storage.local.get([
        'preloadAhead', 'scrollThreshold', 'maxPages', 'viewportFillTarget',
      ]);
      if (cfg.preloadAhead) preloadInput.value = cfg.preloadAhead;
      if (cfg.scrollThreshold) thresholdInput.value = cfg.scrollThreshold;
      if (cfg.maxPages) maxInput.value = cfg.maxPages;
      if (cfg.viewportFillTarget) fillInput.value = cfg.viewportFillTarget;
    } catch (e) {}
  }

  async function saveSettings() {
    const preloadAhead = clamp(parseInt(preloadInput.value, 10), 1, 10, 3);
    const scrollThreshold = clamp(parseInt(thresholdInput.value, 10), 100, 2000, 800);
    const viewportFillTarget = clamp(parseInt(fillInput.value, 10), 1, 10, 3);
    const maxPages = clamp(parseInt(maxInput.value, 10), 1, 200, 50);

    preloadInput.value = preloadAhead;
    thresholdInput.value = scrollThreshold;
    fillInput.value = viewportFillTarget;
    maxInput.value = maxPages;

    await chrome.storage.local.set({
      preloadAhead, scrollThreshold, maxPages, viewportFillTarget,
    });
    await sendMessage('setConfig', {
      preloadAhead, scrollThreshold, maxPages, viewportFillTarget,
    });
  }

  function clamp(v, min, max, fallback) {
    if (Number.isNaN(v)) return fallback;
    return Math.max(min, Math.min(max, v));
  }

  async function refreshStatus() {
    const tab = await getCurrentTab();
    if (!isValidWebPage(tab.url)) {
      statusBadge.textContent = chrome.i18n.getMessage('unavailable');
      statusBadge.className = 'status-badge disabled';
      toggleBtn.textContent = chrome.i18n.getMessage('onlyWeb');
      toggleBtn.disabled = true;
      loadedCount.textContent = '-';
      nextUrlEl.textContent = '-';
      return;
    }
    toggleBtn.disabled = false;
    const response = await sendMessage('getStatus');
    if (response && response.error) {
      statusBadge.textContent = chrome.i18n.getMessage('notInjected');
      statusBadge.className = 'status-badge disabled';
      toggleBtn.textContent = chrome.i18n.getMessage('refreshPage');
      loadedCount.textContent = '-';
    } else {
      updateUI(response);
    }
  }

  toggleBtn.addEventListener('click', async () => {
    const response = await sendMessage('getStatus');
    if (response && response.enabled) {
      await sendMessage('disable');
    } else {
      await sendMessage('enable');
    }
    await refreshStatus();
  });

  resetBtn.addEventListener('click', async () => {
    await sendMessage('reset');
    await refreshStatus();
  });

  loadNextBtn.addEventListener('click', async () => {
    loadNextBtn.disabled = true;
    await sendMessage('loadNext');
    setTimeout(async () => {
      loadNextBtn.disabled = false;
      await refreshStatus();
    }, 500);
  });

  [preloadInput, thresholdInput, fillInput, maxInput].forEach((input) => {
    input.addEventListener('change', saveSettings);
  });

  await loadSettings();
  await refreshStatus();
});
