# 📖 AutoPage

A Chrome extension that auto-detects next-page links and silently loads subsequent content inline as you read. No more clicking "next chapter" — just scroll.

[中文](#中文) | [English](#english)

---

## ✨ Features

- **Smart detection** — auto-detects "next page", "next chapter", "下一页", "下一章" and more
- **Smart preloading** — reads ahead based on your position; when you finish Chapter 1, Chapter 4 is already loaded
- **Content extraction** — strips ads, navigation, and clutter; keeps the good stuff
- **Invisible loading** — background fetching with zero visual interruption
- **Chapter separators** — elegant dividers with section titles between loaded content
- **Bilingual UI** — English and Chinese interface, auto-detected from your browser
- **Customizable** — preload count, trigger distance, max pages all adjustable

## 📦 Installation

1. Download or clone this repo
2. Open Chrome → `chrome://extensions/`
3. Enable "Developer mode" (top right)
4. Click "Load unpacked"
5. Select the `novel-auto-page/` folder

## 🎯 Usage

1. Open any paginated webpage (novels, articles, manga, forums, etc.)
2. Click the AutoPage icon in your toolbar
3. Click "Enable Auto Page"
4. That's it — content loads as you read

## ⚙️ Settings

| Setting | Description | Default |
|---------|-------------|---------|
| Preload pages | Pages to preload per batch | 3 |
| Trigger distance | Distance from bottom to trigger loading (px) | 800 |
| Fill viewport | Stop auto-fill when page reaches N× viewport height | 3 |
| Max pages | Maximum pages to load (safety limit) | 50 |

## 🛠 How It Works

### 1. Link Detection
- Dedicated selectors: `#nextChapter`, `.next-page`, `a[rel="next"]`, etc.
- Text pattern matching with scoring (supports both English and Chinese)
- Auto-excludes "previous page" links

### 2. Smart Preloading
- Triggers when you've scrolled past each chapter separator
- Ensures you're always reading ahead without waiting

### 3. Content Extraction
- Priority-based selector matching (`#content`, `#chaptercontent`, `.read-content`, etc.)
- Fallback: paragraph-density scoring algorithm
- Cleans scripts, ads, navigation, and pagination noise
- Converts relative URLs to absolute to prevent broken images/links

### 4. Background Fetching
- Uses an invisible background tab to load pages
- Goes through the browser's full network stack (same cookies, headers, and TLS as normal navigation)
- Avoids CORS restrictions and anti-bot detection
- Auto-retry on timeout (up to 3 attempts)

## 📁 Project Structure

```
novel-auto-page/
├── manifest.json          # Extension config (MV3, i18n)
├── _locales/
│   ├── zh/messages.json   # Chinese translations
│   └── en/messages.json   # English translations
├── content.js             # Content script: detect, extract, merge, preload
├── content.css            # Separators, loading indicator, toast styles
├── background.js          # Service worker: background tab fetching + badge
├── popup.html             # Popup UI
├── popup.js               # Popup logic + settings persistence
├── icons/                 # Extension icons
└── README.md
```

## 🌐 Compatibility

- Chrome 88+ (Manifest V3)
- Works on most paginated websites (novels, articles, manga, forums, etc.)
- English & Chinese interface (auto-detected from browser language)

## 📝 Notes

- Sites with aggressive anti-bot protection may still block fetching
- Paid/encrypted content typically cannot be extracted
- Content extraction uses heuristics — unusual site layouts may not work perfectly
- Fetched links open in new tabs to keep the reading page intact

## 📄 License

MIT License

---

<h2 id="center">中文</h2>

一个智能识别"下一页 / 下一章"链接，并**提前把后续内容抓取、合并到当前页面下方**的 Chrome 插件，无需跳转页面，享受连续阅读体验。

## ✨ 功能特点

- **智能识别**：自动检测"下一章""下一页""next chapter"等翻页链接（中/英文）
- **智能预加载**：根据阅读位置动态触发，读完第1章时第4章已就绪
- **正文提取**：过滤广告、脚本、导航等干扰元素，保留纯净正文
- **无感加载**：后台抓取，零视觉干扰
- **章节分隔条**：已加载内容之间有金色分隔条和标题
- **多语言支持**：根据系统语言自动切换中/英文界面
- **可配置**：预加载页数、触发距离、续填视口倍数、最大加载页数均可调

## 📦 安装方法

1. 下载或克隆本仓库
2. 打开 Chrome，进入 `chrome://extensions/`
3. 开启右上角「开发者模式」
4. 点击「加载已解压的扩展程序」
5. 选择 `novel-auto-page/` 文件夹

## 🎯 使用方式

1. 打开任意带"下一页 / 下一章"链接的网页（小说、漫画、长文等）
2. 点击工具栏上的插件图标
3. 点击「启用自动翻页」
4. 插件会立即预加载后续内容到页面下方，向下滚动即可连续阅读

## ⚙️ 设置选项

| 选项 | 说明 | 默认值 |
|------|------|--------|
| 预加载页数 | 每批提前加载多少页 | 3 |
| 触发距离 | 距底部多少 px 时触发下一批（兜底） | 800 |
| 续填视口 | 页面总高度达到视口几倍时暂停自动续填 | 3 |
| 最多加载 | 单次启用最多加载多少页（安全上限） | 50 |

## 🛠 技术实现

### 1. 链接识别
- 专用选择器：`#nextChapter`、`.next-page`、`a[rel="next"]` 等
- 文本匹配打分：匹配"下一章 / 下一页 / next chapter"等，按权重打分
- 自动排除"上一页 / prev"等反向链接

### 2. 智能预加载
- 用户每滚过一个章节分隔线就触发一次加载
- 确保读到第 N 章时，第 N+3 章已在后台加载好

### 3. 正文提取
- 优先命中已知正文选择器（`#content`、`#chaptercontent`、`.read-content` 等）
- 兜底：按「段落密度 + 文字量」打分，取最密集的容器
- 清除脚本、样式、广告、导航、分页等噪声节点
- 相对 URL 转绝对 URL，避免图片/链接错位

### 4. 后台抓取
- 使用不可见后台标签页加载页面
- 走浏览器完整网络栈（携带完整 Cookie、请求头、TLS）
- 绕过 CORS 限制和反爬检测
- 超时自动重试（最多 3 次）

## 📁 项目结构

```
novel-auto-page/
├── manifest.json          # 插件配置（MV3，i18n）
├── _locales/
│   ├── zh/messages.json   # 中文翻译
│   └── en/messages.json   # 英文翻译
├── content.js             # 内容脚本：识别、提取、合并、预加载
├── content.css            # 分隔条 / 加载指示器 / toast 样式
├── background.js          # service worker：后台标签页抓取 + badge
├── popup.html             # 弹窗界面
├── popup.js               # 弹窗逻辑 + 设置持久化
├── icons/                 # 图标
└── README.md
```

## 🌐 兼容性

- Chrome 88+（Manifest V3）
- 适用于大多数分页 / 分章网站（小说、长文、漫画等）
- 支持中文 / 英文界面（根据系统语言自动切换）

## 📝 注意事项

- 部分站点有反爬或需要登录，已通过后台标签页加载尽量兼容，但仍可能失败
- 付费 / 加密章节通常无法提取
- 正文提取基于启发式算法，个别站点结构特殊时可能提取不准
- 抓取的相对链接会被转成绝对链接，并在新标签打开，避免离开当前长页面

## 📄 许可证

MIT License
