/**
 * AutoPage - Content Script (v3)
 *
 * 工作原理：
 *  1. 在当前页面识别"下一页 / 下一章"链接（中/英文）
 *  2. 通过 background service worker 抓取该 URL（绕过 CORS）
 *  3. 用 DOMParser 解析 HTML，提取正文容器
 *  4. 把正文合并到当前页面下方（带章节分隔条），不跳转页面
 *  5. 智能预加载：根据阅读位置动态触发，确保读到 N 时 N+1 已就绪
 */

(function () {
  'use strict';

  const PREFIX = 'ap-';

  const state = {
    enabled: false,
    isLoading: false,
    nextUrl: null,
    loadedUrls: new Set(),
    loadedCount: 0,
    preloadAhead: 3,
    maxPages: 50,
    scrollThreshold: 800,
    viewportFillTarget: 3,
    container: null,
    scrollTarget: null,
    lang: 'en',
  };

  // ---------- i18n ----------

  function t(key, args) {
    try {
      let msg = chrome.i18n.getMessage(key, args);
      if (msg) return msg;
    } catch (e) {}
    return key;
  }

  // ---------- 下一页链接识别 ----------

  // 中文模式
  const ZH_PATTERNS = [
    /下一章/, /下一节/, /下一页/, /下一篇/, /下一话/, /下一集/, /下页/, /下章/,
    /继续阅读/, /本章未完/, /未完待续/,
  ];

  // 英文模式
  const EN_PATTERNS = [
    /next\s*chapter/i, /next\s*page/i, /next\s*episode/i, /next\s*section/i,
    /next\s*part/i, /continue\s*reading/i, /keep\s*reading/i,
    /next\s*>/, /next\s*>>/, /»/, /next$/i,
  ];

  function getNextPatterns() {
    if (state.lang === 'zh' || state.lang.startsWith('zh')) {
      return [...ZH_PATTERNS, ...EN_PATTERNS];
    }
    return [...EN_PATTERNS, ...ZH_PATTERNS];
  }

  function isPrevLink(text) {
    if (state.lang === 'zh' || state.lang.startsWith('zh')) {
      if (/上一章|上一节|上一页|上页/.test(text)) return true;
    }
    if (/prev(ious)?\s*(page|chapter|section)?/i.test(text)) return true;
    return false;
  }

  // 已知正文选择器（按优先级）
  const CONTENT_SELECTORS = [
    '#chaptercontent', '#chapter-content', '#chapter_content', '#ChapterContent',
    '#booktext', '#book-txt', '#booktxt', '#BookText', '#booktexttxt',
    '#content', '#contents', '#Content', '#acontent', '#nr1', '#nr', '#neirong',
    '#htmlContent', '#htmlcontent', '#text-content', '#txtContent',
    '#txt', '#Text', '#noveltext', '#novel_text',
    '.chapter-content', '.chapter_content', '.read-content', '.read_content',
    '.novel-content', '.content-text', '.content-body', '.article-content',
    '.readbody', '.read_body', '.txt', '.text', '.content', '.chapter',
    '.novel', '#novel', '.bookpage', '#bookpage',
    'article', 'main',
  ];

  // 标题选择器
  const TITLE_SELECTORS = [
    'h1', 'h2', '.chapter-title', '.chapter_title', '#chapter-title',
    '.title', '.bookname', '#bookname', '.headline',
  ];

  // 需要从正文中剔除的元素
  const NOISE_SELECTORS = [
    'script', 'style', 'iframe', 'noscript', 'svg', 'link', 'meta',
    '.ad', '.ads', '.adsbygoogle', '.advertisement', '.ad-box',
    'nav', '.nav', '.navigation', '.navbar',
    '.pager', '.pagination', '.page-nav', '.chapter-nav', '.bottem1', '.bottem2',
    '.bottem', '.bottom', '.footer', '#footer',
    '.share', '.social', '.comment', '#comment',
  ];

  function log(...args) { console.log('[AutoPage]', ...args); }
  function warn(...args) { console.warn('[AutoPage]', ...args); }

  function isValidUrl(url) {
    if (!url) return false;
    const u = url.trim();
    return /^https?:\/\//i.test(u) &&
      !/^(javascript|mailto|tel|data|blob|about|chrome|file|edge):/i.test(u);
  }

  function getText(el) {
    if (!el) return '';
    return (el.textContent || el.innerText || el.title || el.alt || '').trim();
  }

  function isNextLink(el) {
    const rel = el.getAttribute && el.getAttribute('rel');
    if (rel === 'next') return true;

    const text = getText(el);
    const ariaLabel = el.getAttribute && el.getAttribute('aria-label') || '';
    const href = el.href || '';

    for (const p of getNextPatterns()) {
      if (p.test(text)) return true;
      if (p.test(ariaLabel)) return true;
      if (p.test(href)) return true;
    }

    if (el.parentElement) {
      const pt = getText(el.parentElement);
      if (pt.length < 60) {
        for (const p of getNextPatterns()) {
          if (p.test(pt)) return true;
        }
      }
    }
    return false;
  }

  function findNextLinkInDocument(doc) {
    if (!doc) return null;

    const special = [
      '#nextChapter', '#next_chapter', '#nextPage', '#next_page',
      '#nextchapter', '#nextpage', '.next-chapter', '.next_chapter',
      '.next-page', '.next_page', '.nextChapter', '.nextPage',
      'a[rel="next"]', '[id*="next"] a', '[class*="next"] a',
    ];
    for (const sel of special) {
      try {
        const els = doc.querySelectorAll(sel);
        for (const el of els) {
          const link = el.tagName === 'A' ? el : el.querySelector('a');
          const href = link && link.href;
          if (href && isValidUrl(href) && !state.loadedUrls.has(href)) {
            return href;
          }
        }
      } catch (e) {}
    }

    const candidates = [];
    const links = doc.querySelectorAll('a[href]');
    const patterns = getNextPatterns();

    for (const link of links) {
      if (!isValidUrl(link.href)) continue;
      if (state.loadedUrls.has(link.href)) continue;
      if (!isNextLink(link)) continue;

      let score = 0;
      const text = getText(link);

      if (/下一章/.test(text)) score += 100;
      else if (/next\s*chapter/i.test(text)) score += 100;
      else if (/下一节|下一集/.test(text)) score += 90;
      else if (/next\s*section/i.test(text)) score += 90;
      else if (/下一页|下页/.test(text)) score += 70;
      else if (/next\s*page/i.test(text)) score += 70;
      else score += 40;

      if (isPrevLink(text)) continue;

      candidates.push({ href: link.href, score, text: text.slice(0, 30) });
    }

    if (candidates.length) {
      candidates.sort((a, b) => b.score - a.score);
      return candidates[0].href;
    }
    return null;
  }

  // ---------- 正文提取 ----------

  function extractTitle(doc) {
    for (const sel of TITLE_SELECTORS) {
      const el = doc.querySelector(sel);
      if (el && getText(el).length > 0) {
        return getText(el).slice(0, 120);
      }
    }
    return (doc.title || '').slice(0, 120);
  }

  function cleanNode(node) {
    node.querySelectorAll(NOISE_SELECTORS.join(',')).forEach((el) => el.remove());
    return node;
  }

  function extractContent(doc) {
    for (const sel of CONTENT_SELECTORS) {
      const el = doc.querySelector(sel);
      if (el) {
        const text = getText(el);
        if (text.length > 100) {
          return cleanNode(el.cloneNode(true));
        }
      }
    }

    let best = null;
    let bestScore = 0;
    const candidates = doc.querySelectorAll('div, article, section, main');
    for (const el of candidates) {
      const text = el.innerText || el.textContent || '';
      if (text.length < 150) continue;
      const paragraphs = el.querySelectorAll('p').length;
      const brs = el.querySelectorAll('br').length;
      const childDivs = el.querySelectorAll(':scope > div').length;
      const textLen = text.replace(/\s/g, '').length;
      const paraScore = paragraphs * 80 + brs * 20;
      const penalty = childDivs * 60 + textLen * 0.05;
      const score = paraScore - penalty;
      if (score > bestScore && (paragraphs >= 3 || textLen > 400)) {
        bestScore = score;
        best = el;
      }
    }
    if (best) {
      return cleanNode(best.cloneNode(true));
    }

    const bodyText = getText(doc.body);
    if (bodyText.length > 100) {
      return cleanNode(doc.body.cloneNode(true));
    }
    return null;
  }

  function fixUrls(root, baseUrl) {
    root.querySelectorAll('img[src]').forEach((img) => {
      try {
        img.src = new URL(img.getAttribute('src'), baseUrl).href;
      } catch (e) {}
    });
    root.querySelectorAll('a[href]').forEach((a) => {
      try {
        a.href = new URL(a.getAttribute('href'), baseUrl).href;
      } catch (e) {}
    });
    root.querySelectorAll('a[href]').forEach((a) => {
      a.setAttribute('target', '_blank');
      a.setAttribute('rel', 'noopener noreferrer');
    });
  }

  // ---------- 抓取 ----------

  function fetchViaBackground(url) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(
          { action: 'fetchPage', url },
          (response) => {
            if (chrome.runtime.lastError) {
              resolve({ success: false, error: chrome.runtime.lastError.message });
            } else {
              resolve(response || { success: false, error: 'no response' });
            }
          }
        );
      } catch (e) {
        resolve({ success: false, error: e.message });
      }
    });
  }

  // ---------- UI ----------

  function showLoading() {
    let el = document.querySelector('.' + PREFIX + 'loading');
    if (!el) {
      el = document.createElement('div');
      el.className = PREFIX + 'loading';
      document.body.appendChild(el);
    }
    el.classList.add(PREFIX + 'loading-show');
  }

  function hideLoading() {
    const el = document.querySelector('.' + PREFIX + 'loading');
    if (el) el.classList.remove(PREFIX + 'loading-show');
  }

  function ensureContainer() {
    if (state.container && document.body.contains(state.container)) return state.container;
    const c = document.createElement('div');
    c.className = PREFIX + 'container';
    document.body.appendChild(c);
    state.container = c;
    return c;
  }

  function createContentBlock(title, contentNode, url, index) {
    const block = document.createElement('div');
    block.className = PREFIX + 'block';
    block.dataset.url = url;

    const sep = document.createElement('div');
    sep.className = PREFIX + 'separator';
    sep.innerHTML = ''
      + '<div class="' + PREFIX + 'sep-line"></div>'
      + '<div class="' + PREFIX + 'sep-title">'
      + '<span class="' + PREFIX + 'sep-name"></span>'
      + '</div>'
      + '<div class="' + PREFIX + 'sep-line"></div>';
    sep.querySelector('.' + PREFIX + 'sep-name').textContent = title || url;

    const body = document.createElement('div');
    body.className = PREFIX + 'content';
    body.appendChild(contentNode);

    block.appendChild(sep);
    block.appendChild(body);
    return block;
  }

  function toast(msg, type) {
    const el = document.createElement('div');
    el.className = PREFIX + 'toast ' + (type === 'error' ? PREFIX + 'toast-error' : '');
    el.textContent = msg;
    document.body.appendChild(el);
    requestAnimationFrame(() => el.classList.add(PREFIX + 'toast-show'));
    setTimeout(() => {
      el.classList.remove(PREFIX + 'toast-show');
      setTimeout(() => el.remove(), 300);
    }, 2600);
  }

  // ---------- 核心：抓取并追加一页 ----------

  async function loadAndAppend(url) {
    if (state.loadedUrls.has(url)) return false;
    state.loadedUrls.add(url);

    showLoading();
    try {
      const res = await fetchViaBackground(url);
      if (!res || !res.success) {
        warn('fetch failed:', url, res && res.error);
        return false;
      }

      const doc = new DOMParser().parseFromString(res.html, 'text/html');

      state.nextUrl = findNextLinkInDocument(doc);

      const title = extractTitle(doc);

      if (/章节列表|目录|索引|index|booklist|table\s*of\s*contents/i.test(title) && !extractContent(doc)) {
        warn('catalog page, skip:', title);
        return false;
      }

      const content = extractContent(doc);
      if (!content) {
        warn('no content extracted, skip:', url);
        return false;
      }

      fixUrls(content, url);

      const container = ensureContainer();
      state.loadedCount++;
      const block = createContentBlock(title, content, url, state.loadedCount);
      container.appendChild(block);

      log('loaded #' + state.loadedCount + ':', title);
      return true;
    } catch (e) {
      warn('load error:', e);
      return false;
    } finally {
      hideLoading();
    }
  }

  // ---------- 滚动容器 & 视口判断 ----------

  function findScrollContainer() {
    const selectors = [
      '#content', '#chapter-content', '#chapter_content',
      '#book-content', '#novel-content', '.content',
      '.chapter-content', '.read-content', 'article', 'main',
      '.scroll-container', '#scroll-container',
    ];
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (el && el.scrollHeight > el.clientHeight * 1.5) return el;
    }
    return null;
  }

  function getViewportHeight() {
    const t = state.scrollTarget;
    if (t && t !== window) return t.clientHeight;
    return window.innerHeight;
  }

  function getPageScrollHeight() {
    const t = state.scrollTarget;
    if (t && t !== window) return t.scrollHeight;
    return document.documentElement.scrollHeight;
  }

  function getScrollTop() {
    const t = state.scrollTarget;
    if (t && t !== window) return t.scrollTop;
    return window.pageYOffset || document.documentElement.scrollTop;
  }

  // ---------- 加载调度 ----------

  // 用户每读完一个已加载的块（滚过其分隔线），就触发一次加载
  // 这样读完第 1 章时，第 4 章已经在后台加载好了
  function shouldPreload() {
    if (!state.nextUrl) return false;
    if (state.isLoading) return false;

    const blocks = document.querySelectorAll('.' + PREFIX + 'block');
    if (blocks.length === 0) return false;

    const userViewTop = getScrollTop();

    // 找到用户视野顶部之后的第一个分隔线（即用户刚读完的那个块）
    // 每经过一个分隔线就触发一次加载
    for (let i = 0; i < blocks.length; i++) {
      const block = blocks[i];
      const sepLine = block.querySelector('.' + PREFIX + 'sep-line');
      if (!sepLine) continue;
      const sepTop = sepLine.offsetTop;

      // 用户已经滚过了这个分隔线（即已读完这个块）
      if (sepTop < userViewTop) {
        // 检查这个块是否已经触发过加载
        if (!block.dataset.preloadTriggered) {
          block.dataset.preloadTriggered = '1';
          return true;
        }
      }
    }

    return false;
  }

  async function loadBatch() {
    if (state.isLoading) return;
    state.isLoading = true;
    let loaded = 0;
    let consecutiveFails = 0;
    const MAX_CONSECUTIVE_FAILS = 3;

    while (
      state.nextUrl &&
      loaded < state.preloadAhead &&
      state.loadedCount < state.maxPages
    ) {
      const url = state.nextUrl;
      const ok = await loadAndAppend(url);
      if (!ok) {
        consecutiveFails++;
        if (consecutiveFails >= MAX_CONSECUTIVE_FAILS) {
          warn('consecutive fails:', MAX_CONSECUTIVE_FAILS, 'stop');
          break;
        }
        continue;
      }
      consecutiveFails = 0;
      loaded++;
    }
    state.isLoading = false;
    updateBadge();

    if (!state.nextUrl && state.loadedCount > 0) {
      toast(t('toastLastPage', state.loadedCount));
    } else if (loaded === 0 && state.loadedCount === 0) {
      toast(t('toastNoLink'), 'error');
    }
  }

  let ticking = false;
  function onScroll() {
    if (!state.enabled || state.isLoading) return;
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      if (shouldPreload()) {
        loadBatch();
      }
      ticking = false;
    });
  }

  // ---------- 启用 / 禁用 ----------

  function updateBadge() {
    try {
      const text = state.enabled ? (state.loadedCount > 0 ? String(state.loadedCount) : 'on') : '';
      chrome.runtime.sendMessage({ action: 'setBadge', text });
    } catch (e) {}
  }

  async function enable() {
    if (state.enabled) return;

    // 检测语言
    const uiLang = chrome.i18n.getUILanguage();
    state.lang = uiLang && uiLang.startsWith('zh') ? 'zh' : 'en';

    try {
      const cfg = await chrome.storage.local.get([
        'preloadAhead', 'maxPages', 'scrollThreshold', 'viewportFillTarget',
      ]);
      if (cfg.preloadAhead) state.preloadAhead = cfg.preloadAhead;
      if (cfg.maxPages) state.maxPages = cfg.maxPages;
      if (cfg.scrollThreshold) state.scrollThreshold = cfg.scrollThreshold;
      if (cfg.viewportFillTarget) state.viewportFillTarget = cfg.viewportFillTarget;
    } catch (e) {}

    state.enabled = true;
    state.loadedUrls = new Set([window.location.href]);
    state.loadedCount = 0;
    state.nextUrl = findNextLinkInDocument(document);
    state.container = null;
    document.querySelectorAll('.' + PREFIX + 'container, .' + PREFIX + 'toast')
      .forEach((el) => el.remove());

    state.scrollTarget = findScrollContainer() || window;
    state.scrollTarget.addEventListener('scroll', onScroll, { passive: true });
    if (state.scrollTarget !== window) {
      window.addEventListener('scroll', onScroll, { passive: true });
    }

    toast(t('toastEnabled'));
    log('enabled, next:', state.nextUrl);
    updateBadge();

    if (state.nextUrl) {
      loadBatch();
    } else {
      toast(t('toastNoLink'), 'error');
    }
  }

  function disable() {
    if (!state.enabled) return;
    state.enabled = false;
    state.isLoading = false;

    const t = state.scrollTarget || window;
    t.removeEventListener('scroll', onScroll);
    if (t !== window) window.removeEventListener('scroll', onScroll);

    updateBadge();
    log('disabled');
  }

  function reset() {
    disable();
    state.loadedUrls = new Set();
    state.loadedCount = 0;
    state.nextUrl = null;
    document.querySelectorAll('.' + PREFIX + 'container, .' + PREFIX + 'toast')
      .forEach((el) => el.remove());
    updateBadge();
    log('reset');
  }

  // ---------- 消息 ----------

  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    switch (request.action) {
      case 'enable':
        enable().then(() => sendResponse({ success: true, enabled: state.enabled }));
        return true;
      case 'disable':
        disable();
        sendResponse({ success: true, enabled: state.enabled });
        break;
      case 'toggle':
        if (state.enabled) {
          disable();
          sendResponse({ success: true, enabled: state.enabled });
        } else {
          enable().then(() => sendResponse({ success: true, enabled: state.enabled }));
          return true;
        }
        break;
      case 'loadNext':
        loadBatch().then(() => sendResponse({ success: true }));
        return true;
      case 'getStatus':
        sendResponse({
          success: true,
          enabled: state.enabled,
          isLoading: state.isLoading,
          nextUrl: state.nextUrl,
          loadedCount: state.loadedCount,
          preloadAhead: state.preloadAhead,
          viewportFillTarget: state.viewportFillTarget,
        });
        break;
      case 'setConfig':
        if (typeof request.preloadAhead === 'number') state.preloadAhead = request.preloadAhead;
        if (typeof request.scrollThreshold === 'number') state.scrollThreshold = request.scrollThreshold;
        if (typeof request.maxPages === 'number') state.maxPages = request.maxPages;
        if (typeof request.viewportFillTarget === 'number') state.viewportFillTarget = request.viewportFillTarget;
        sendResponse({ success: true });
        break;
      case 'reset':
        reset();
        sendResponse({ success: true });
        break;
    }
    return true;
  });

  log('content script v3 loaded');
})();
