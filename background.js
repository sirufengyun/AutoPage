/**
 * AutoPage - Background Service Worker (v6)
 *
 * 抓取策略：
 *   - 使用 chrome.tabs.create({ active: false }) 在后台加载页面
 *   - 完成后提取 HTML 并关闭标签页
 *   - 增加超时和重试机制，应对全屏下浏览器节流后台标签页的情况
 */

// 安装时初始化默认配置
chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.set({
    preloadAhead: 3,
    maxPages: 50,
    scrollThreshold: 800,
    viewportFillTarget: 3,
  });
});

function fetchPage(url, retryCount) {
  if (retryCount == null) retryCount = 0;
  const MAX_RETRY = 2;

  return new Promise((resolve) => {
    let tabId = null;
    let timeoutId = null;
    let resolved = false;

    function cleanup() {
      if (timeoutId) { clearTimeout(timeoutId); timeoutId = null; }
      if (tabId != null) {
        chrome.tabs.remove(tabId).catch(() => {});
        tabId = null;
      }
      chrome.tabs.onUpdated.removeListener(onUpdated);
    }

    function finish(result) {
      if (resolved) return;
      resolved = true;
      cleanup();
      resolve(result);
    }

    function onUpdated(id, info) {
      if (id !== tabId) return;
      if (info.status === 'complete') {
        setTimeout(() => {
          chrome.scripting.executeScript(
            { target: { tabId }, func: () => document.documentElement.outerHTML },
            (results) => {
              if (chrome.runtime.lastError || !results || !results[0]) {
                finish({ success: false, error: chrome.runtime.lastError?.message || 'extract failed' });
                return;
              }
              finish({ success: true, html: results[0].result, finalUrl: url });
            }
          );
        }, 800);
      }
    }

    // 全屏下后台标签页可能被节流，给更长的超时时间
    timeoutId = setTimeout(() => {
      if (retryCount < MAX_RETRY) {
        console.log('[AutoPage] timeout, retry', retryCount + 1, 'for', url);
        cleanup();
        fetchPage(url, retryCount + 1).then(resolve);
      } else {
        finish({ success: false, error: 'timeout after retries' });
      }
    }, 30000);

    chrome.tabs.create({ url, active: false }, (tab) => {
      if (chrome.runtime.lastError || !tab) {
        finish({ success: false, error: chrome.runtime.lastError?.message || 'create tab failed' });
        return;
      }
      tabId = tab.id;
      chrome.tabs.onUpdated.addListener(onUpdated);
    });
  });
}

// ---------- 消息处理 ----------

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'fetchPage') {
    fetchPage(request.url)
      .then((result) => sendResponse(result))
      .catch((e) => sendResponse({ success: false, error: e.message }));
    return true;
  }

  if (request.action === 'setBadge') {
    try {
      const tabId = sender.tab && sender.tab.id;
      if (tabId != null) {
        chrome.action.setBadgeText({ text: request.text || '', tabId });
        if (request.text) {
          chrome.action.setBadgeBackgroundColor({ color: '#4CAF50', tabId });
        }
      }
    } catch (e) {}
    sendResponse({ success: true });
    return true;
  }

  if (request.action === 'getTabId') {
    sendResponse({ tabId: sender.tab && sender.tab.id });
    return true;
  }
});

console.log('[AutoPage] background service worker v6 loaded');
