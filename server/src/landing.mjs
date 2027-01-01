const REPO_URL = 'https://github.com/cuisongliu/kettu-github-relay'
const PLUGIN_TREE_URL = `${REPO_URL}/tree/main/plugin`
const RELEASE_ZIP_URL = `${REPO_URL}/releases/latest/download/github-relay-bot.zip`
const RELEASES_URL = `${REPO_URL}/releases`

/** @param {unknown} value */
function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/** @param {string} value */
function safeSlug(value) {
  return /^[A-Za-z0-9-]+$/.test(value) ? value : ''
}

const CAT_BOT_SVG = `<svg viewBox="0 0 512 512" width="52" height="52" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <defs>
    <linearGradient id="cb-bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#161b22"/><stop offset="100%" stop-color="#0a0e14"/></linearGradient>
    <radialGradient id="cb-eye" cx="50%" cy="50%" r="55%"><stop offset="0%" stop-color="#56d364"/><stop offset="100%" stop-color="#2ea043"/></radialGradient>
  </defs>
  <rect width="512" height="512" rx="112" fill="url(#cb-bg)"/>
  <rect x="6" y="6" width="500" height="500" rx="106" fill="none" stroke="#30363d" stroke-width="5"/>
  <path d="M142 184C138 144 146 112 160 100C172 90 206 116 224 134C234 132 245 130 256 130C267 130 278 132 288 134C306 116 340 90 352 100C366 112 374 144 370 184C394 208 404 242 404 276C404 344 352 384 294 392L294 428C294 438 286 446 276 446L236 446C226 446 218 438 218 428L218 392C160 384 108 344 108 276C108 242 118 208 142 184Z" fill="#f0f6fc"/>
  <rect x="148" y="218" width="216" height="122" rx="54" fill="#0d1117"/>
  <rect x="192" y="255" width="32" height="50" rx="16" fill="url(#cb-eye)"/>
  <rect x="288" y="255" width="32" height="50" rx="16" fill="url(#cb-eye)"/>
  <circle cx="256" cy="408" r="9" fill="#2ea043"/>
  <circle cx="388" cy="126" r="46" fill="#0d1117"/>
  <circle cx="388" cy="126" r="32" fill="#3fb950"/>
</svg>`

const FAVICON_DATA_URI = `data:image/svg+xml,${encodeURIComponent(CAT_BOT_SVG)}`

/**
 * Renders the public landing page for the GitHub Live Bot relay server (`GET /`).
 * Never exposes secrets, tokens, keys, or private tenant data.
 * @param {{ origin: string; appConfigured: boolean; oauthConfigured: boolean; appSlug?: string | null; version: string }} info
 */
export function renderLandingPageHtml({ origin, appConfigured, oauthConfigured, appSlug, version }) {
  const slug = safeSlug(String(appSlug ?? ''))
  const installAppUrl = slug ? `https://github.com/apps/${slug}/installations/new` : ''
  const ready = appConfigured && oauthConfigured
  const safeOrigin = escapeHtml(origin)
  const safeVersion = escapeHtml(version)

  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>GitHub 实时助手 · Kettu 中转服务</title>
  <link rel="icon" type="image/svg+xml" href="${FAVICON_DATA_URI}" />
  <style>
    :root {
      color-scheme: light dark;
      --bg: #f6f8fa;
      --surface: #ffffff;
      --subtle: #f0f3f6;
      --text: #1f2328;
      --muted: #59636e;
      --border: #d1d9e0;
      --accent: #1f883d;
      --accent-bg: #dafbe1;
      --accent-fg: #116329;
      --warn-bg: #fff8c5;
      --warn-fg: #9a6700;
      --btn-bg: #1f2328;
      --btn-fg: #ffffff;
      --code-bg: #f6f8fa;
      --link: #0969da;
      --shadow: 0 10px 30px rgba(31, 35, 40, 0.06);
    }
    @media (prefers-color-scheme: dark) {
      :root {
        --bg: #0d1117;
        --surface: #161b22;
        --subtle: #1c2128;
        --text: #e6edf3;
        --muted: #8b949e;
        --border: #30363d;
        --accent: #3fb950;
        --accent-bg: rgba(46, 160, 67, 0.18);
        --accent-fg: #56d364;
        --warn-bg: rgba(187, 128, 9, 0.18);
        --warn-fg: #e3b341;
        --btn-bg: #e6edf3;
        --btn-fg: #0d1117;
        --code-bg: #0d1117;
        --link: #58a6ff;
        --shadow: 0 12px 32px rgba(0, 0, 0, 0.35);
      }
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Segoe UI", system-ui, sans-serif;
      background: var(--bg);
      color: var(--text);
      line-height: 1.6;
      font-size: 14px;
      padding: 28px 18px 48px;
    }
    .wrap { max-width: 900px; margin: 0 auto; display: flex; flex-direction: column; gap: 18px; }
    .topbar { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
    .brand-mini { display: inline-flex; align-items: center; gap: 8px; font-weight: 600; font-size: 13px; color: var(--muted); }
    .lang-btn {
      border: 1px solid var(--border);
      background: var(--surface);
      color: var(--text);
      border-radius: 999px;
      padding: 4px 12px;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
    }
    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 16px;
      padding: 24px;
      box-shadow: var(--shadow);
    }
    .hero { display: flex; flex-direction: column; gap: 16px; padding: 30px 28px; }
    .hero-head { display: flex; align-items: center; gap: 16px; flex-wrap: wrap; }
    .hero-logo { width: 56px; height: 56px; flex-shrink: 0; border-radius: 14px; overflow: hidden; box-shadow: 0 6px 18px rgba(0, 0, 0, 0.16); }
    .hero-logo svg { width: 56px; height: 56px; display: block; }
    h1 { font-size: 24px; font-weight: 700; letter-spacing: -0.02em; display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
    .pill {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 12px;
      font-weight: 600;
      padding: 3px 10px;
      border-radius: 999px;
      background: ${ready ? 'var(--accent-bg)' : 'var(--warn-bg)'};
      color: ${ready ? 'var(--accent-fg)' : 'var(--warn-fg)'};
    }
    .dot { width: 8px; height: 8px; border-radius: 50%; background: currentColor; }
    .lead { color: var(--muted); font-size: 15px; max-width: 68ch; }
    .cta { display: flex; gap: 10px; flex-wrap: wrap; margin-top: 2px; }
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      text-decoration: none;
      border-radius: 9px;
      padding: 9px 16px;
      font-size: 13px;
      font-weight: 600;
      border: 1px solid var(--border);
      background: var(--surface);
      color: var(--text);
      transition: transform 0.1s ease, border-color 0.15s ease;
    }
    .btn:hover { border-color: var(--muted); }
    .btn.primary { background: var(--btn-bg); color: var(--btn-fg); border-color: transparent; }
    .meta-row {
      display: flex;
      gap: 14px;
      flex-wrap: wrap;
      font-size: 12px;
      color: var(--muted);
      padding-top: 12px;
      border-top: 1px solid var(--border);
    }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; }
    h2 { font-size: 17px; font-weight: 700; margin-bottom: 12px; }
    .grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
    @media (max-width: 640px) { .grid { grid-template-columns: 1fr; } .hero { padding: 22px 18px; } .card { padding: 18px; } }
    .feat {
      background: var(--subtle);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 14px 16px;
    }
    .feat h3 { font-size: 14px; font-weight: 650; margin-bottom: 4px; }
    .feat p { font-size: 13px; color: var(--muted); }
    .code-wrap {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      background: var(--code-bg);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 12px 14px;
      margin: 8px 0 12px;
    }
    .code-wrap pre {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 12.5px;
      white-space: pre-wrap;
      word-break: break-all;
      color: var(--text);
      margin: 0;
    }
    .copy-btn {
      flex-shrink: 0;
      border: 1px solid var(--border);
      background: var(--surface);
      color: var(--text);
      border-radius: 7px;
      padding: 5px 10px;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
    }
    .steps { list-style: none; display: flex; flex-direction: column; gap: 10px; }
    .steps li {
      display: flex;
      align-items: flex-start;
      gap: 10px;
      background: var(--subtle);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 11px 14px;
      font-size: 13.5px;
    }
    .num {
      width: 22px;
      height: 22px;
      border-radius: 50%;
      background: var(--btn-bg);
      color: var(--btn-fg);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 12px;
      font-weight: 700;
      flex-shrink: 0;
      margin-top: 1px;
    }
    .sec-list { padding-left: 18px; color: var(--muted); font-size: 13px; display: flex; flex-direction: column; gap: 5px; }
    .install-sub { font-size: 13px; color: var(--muted); margin-bottom: 4px; }
    a.link { color: var(--link); text-decoration: none; }
    a.link:hover { text-decoration: underline; }
    footer {
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 10px;
      font-size: 12px;
      color: var(--muted);
      padding: 6px 4px 0;
    }
    footer nav { display: flex; gap: 14px; flex-wrap: wrap; }
    .en { display: none; }
    body.lang-en .zh { display: none; }
    body.lang-en .en { display: initial; }
    body.lang-en div.en, body.lang-en p.en, body.lang-en ul.en, body.lang-en ol.en { display: block; }
    body.lang-en ul.en.sec-list, body.lang-en ol.en.steps { display: flex; }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="topbar">
      <div class="brand-mini">
        <span class="zh">Kettu × GitHub 实时中转服务</span>
        <span class="en">Kettu × GitHub Live Relay</span>
      </div>
      <button type="button" class="lang-btn" id="lang-toggle">English</button>
    </div>

    <section class="card hero">
      <div class="hero-head">
        <div class="hero-logo">${CAT_BOT_SVG}</div>
        <div>
          <h1>
            <span class="zh">GitHub 实时助手</span>
            <span class="en">GitHub Live Bot</span>
            <span class="pill"><span class="dot"></span><span class="zh">${ready ? '服务运行中' : '待完成配置'}</span><span class="en">${ready ? 'Online' : 'Setup Needed'}</span></span>
          </h1>
          <p class="lead">
            <span class="zh">把 GitHub 的 Issue、PR、评论和 CI 事件秒级推送给你本机的 Kettu Bot，免手填地址和 Token，登录一次即可按 Bot 和指令独立管理仓库。</span>
            <span class="en">Real-time GitHub App relay for Kettu Bots. Push Issues, PRs, comments, and CI events straight to your local Kettu — sign in once with zero manual tokens.</span>
          </p>
        </div>
      </div>
      <div class="cta">
        <a class="btn primary" href="${escapeHtml(RELEASE_ZIP_URL)}"><span class="zh">下载最新插件 (.zip)</span><span class="en">Download Plugin (.zip)</span></a>
        ${installAppUrl ? `<a class="btn" href="${escapeHtml(installAppUrl)}" target="_blank" rel="noopener"><span class="zh">在 GitHub 授权仓库</span><span class="en">Authorize Repos on GitHub</span></a>` : ''}
        <a class="btn" href="${escapeHtml(REPO_URL)}" target="_blank" rel="noopener"><span class="zh">GitHub 源码</span><span class="en">GitHub Repo</span></a>
      </div>
      <div class="meta-row">
        <span><span class="zh">中转地址：</span><span class="en">Relay: </span><code class="mono">${safeOrigin}</code></span>
        ${slug ? `<span>GitHub App: <code class="mono">${escapeHtml(slug)}</code></span>` : ''}
        <span><span class="zh">版本：</span><span class="en">Version: </span><code class="mono">v${safeVersion}</code></span>
      </div>
    </section>

    <section class="card">
      <h2><span class="zh">核心特性</span><span class="en">Highlights</span></h2>
      <div class="grid">
        <div class="feat">
          <h3><span class="zh">一键登录，零手填密钥</span><span class="en">One-Click OAuth Login</span></h3>
          <p><span class="zh">装好插件后在左侧栏点一次「用 GitHub 登录」，无需手动填写 URL、Webhook Secret 或 Token。</span><span class="en">Sign in once from the sidebar GitHub page — zero URL, webhook secret, or token entry required.</span></p>
        </div>
        <div class="feat">
          <h3><span class="zh">按 Bot 与指令独立选仓</span><span class="en">Per-Bot &amp; Per-Command Repos</span></h3>
          <p><span class="zh">不同 Bot 可跨组织勾选不同仓库，单条指令也能单独限定只对指定仓库生效。</span><span class="en">Pick repos independently across orgs for each Bot, and optionally restrict any command to specific repos.</span></p>
        </div>
        <div class="feat">
          <h3><span class="zh">多条指令与专属提示词</span><span class="en">Multiple Commands &amp; Prompts</span></h3>
          <p><span class="zh">支持 /bug、/xa、/fix 等多条指令（不误 @ GitHub 用户），每条可配独立提示词或留空直传。</span><span class="en">Configure commands like /bug, /xa, /fix (never @pings GitHub users), each with an optional prompt.</span></p>
        </div>
        <div class="feat">
          <h3><span class="zh">单表情自动替换，零刷屏</span><span class="en">Clean Single-Emoji Reactions</span></h3>
          <p><span class="zh">接单贴 👀，完成后自动换成 👍 / 🚀 并移除 👀；开启「只留在 Kettu」时纯「收到」自动转为表情。</span><span class="en">Reacts 👀 on accept and swaps to 👍 / 🚀 on completion, keeping threads clean and spam-free.</span></p>
        </div>
      </div>
    </section>

    <section class="card">
      <h2><span class="zh">安装插件</span><span class="en">Install Plugin</span></h2>
      <p class="install-sub" style="margin-bottom:10px">
        <span class="zh">方式一（推荐）：打开 Kettu <strong>市场（Marketplace）</strong>，搜索 <strong>「GitHub 实时助手」</strong>（<code class="mono">@cuisongliu/github-relay-bot</code>）一键安装。</span>
        <span class="en">Option 1 (recommended): open Kettu <strong>Marketplace</strong>, search for <strong>GitHub Live Bot</strong> (<code class="mono">@cuisongliu/github-relay-bot</code>), and click <strong>Install</strong>.</span>
      </p>
      <p class="install-sub"><span class="zh">方式二：复制下面这段话发给任意 Kettu Agent 安装最新版。</span><span class="en">Option 2: send this link directly to a Kettu Agent.</span></p>
      <div class="code-wrap">
        <pre id="install-prompt">安装最新版本 GitHub 实时助手插件：
${escapeHtml(PLUGIN_TREE_URL)}</pre>
        <button type="button" class="copy-btn" id="copy-btn"><span class="zh">复制</span><span class="en">Copy</span></button>
      </div>
      <p class="install-sub">
        <span class="zh">方式三：点击上方 <strong>下载最新插件 (.zip)</strong>，在 Kettu <strong>市场 › 添加 › 从文件夹或文件…</strong> 直接导入安装。</span>
        <span class="en">Option 3: download <strong>github-relay-bot.zip</strong> and import it via Kettu <strong>Marketplace › Add › From a folder or file…</strong>.</span>
      </p>
    </section>

    <section class="card">
      <h2><span class="zh">快速上手（4 步）</span><span class="en">Quick Start (4 Steps)</span></h2>
      <ol class="steps zh">
        <li><span class="num">1</span><span><strong>安装插件</strong>：安装本身只加载元数据与权限，不会弹窗登录，也不会主动联网。</span></li>
        <li><span class="num">2</span><span><strong>登录并授权仓库</strong>：打开 Kettu 左侧栏「GitHub」点一次「用 GitHub 登录」，并勾选要开放给 App 的组织或仓库。</span></li>
        <li><span class="num">3</span><span><strong>接入 Bot 渠道</strong>：在任意 Bot 的「设置 › 外部渠道 › + 连接 GitHub 实时助手」打开渠道（完整保留「谁能叫它」与「智能体和模型」）。</span></li>
        <li><span class="num">4</span><span><strong>配置指令与表情</strong>：回到左侧栏「GitHub」选好监听仓库、多条指令（如 <code>/bug</code>、<code>/xa</code>）和接单/完成表情，到 GitHub 发条评论即可秒级响应。</span></li>
      </ol>
      <ol class="steps en">
        <li><span class="num">1</span><span><strong>Install</strong>: passive install with zero login popups or outbound calls on load.</span></li>
        <li><span class="num">2</span><span><strong>Sign in &amp; authorize repos</strong>: open the sidebar GitHub page, sign in once, and select the orgs/repos you want to grant.</span></li>
        <li><span class="num">3</span><span><strong>Connect a Bot channel</strong>: add GitHub Live Bot under any Bot’s External Channels (preserves native roles and model settings).</span></li>
        <li><span class="num">4</span><span><strong>Configure commands &amp; reactions</strong>: pick repos, add commands like <code>/bug</code> / <code>/xa</code>, choose accept/done emoji reactions, and test on any Issue/PR.</span></li>
      </ol>
    </section>

    <section class="card">
      <h2><span class="zh">安全与隐私</span><span class="en">Security &amp; Privacy</span></h2>
      <ul class="sec-list zh">
        <li>服务端严格按 GitHub <code>/user/installations</code> 隔离多租户权限，陌生人无法读取你的私有仓库或接收你的 Webhook。</li>
        <li>登录态签发的随机 <code>kgr_*</code> 会话 Token 在服务端仅存 SHA-256 哈希，退出登录立即吊销。</li>
        <li>本页面仅展示公开服务状态与安装说明，不包含任何私钥、密钥或用户数据。</li>
      </ul>
      <ul class="sec-list en">
        <li>Strict multi-tenant isolation via GitHub <code>/user/installations</code> — users only see and receive webhooks for their own authorized repositories.</li>
        <li>Revocable <code>kgr_*</code> session tokens are stored only as SHA-256 hashes server-side and invalidated immediately on sign-out.</li>
        <li>This page exposes only public status and documentation — never secrets, keys, or private tenant data.</li>
      </ul>
    </section>

    <footer>
      <span>GitHub 实时助手 · MIT License</span>
      <nav>
        <a class="link" href="/health">Health JSON</a>
        <a class="link" href="${escapeHtml(RELEASES_URL)}" target="_blank" rel="noopener">Releases</a>
        <a class="link" href="${escapeHtml(REPO_URL)}/issues" target="_blank" rel="noopener">Issues</a>
        <a class="link" href="${escapeHtml(REPO_URL)}" target="_blank" rel="noopener">GitHub</a>
      </nav>
    </footer>
  </div>
  <script>
    const body = document.body
    const langBtn = document.getElementById('lang-toggle')
    const installPrompt = document.getElementById('install-prompt')
    const copyBtn = document.getElementById('copy-btn')
    let isEn = false
    function applyLang() {
      body.classList.toggle('lang-en', isEn)
      document.documentElement.lang = isEn ? 'en' : 'zh-CN'
      langBtn.textContent = isEn ? '中文' : 'English'
      installPrompt.textContent = isEn
        ? 'Install the latest GitHub Live Bot plugin:\\n${PLUGIN_TREE_URL}'
        : '安装最新版本 GitHub 实时助手插件：\\n${PLUGIN_TREE_URL}'
    }
    langBtn.onclick = () => { isEn = !isEn; applyLang() }
    copyBtn.onclick = async () => {
      try {
        await navigator.clipboard.writeText(installPrompt.textContent || '')
        copyBtn.textContent = isEn ? 'Copied' : '已复制'
        setTimeout(() => { copyBtn.textContent = isEn ? 'Copy' : '复制' }, 1500)
      } catch {
        copyBtn.textContent = isEn ? 'Select & copy' : '请手动复制'
      }
    }
  </script>
</body>
</html>`
}
