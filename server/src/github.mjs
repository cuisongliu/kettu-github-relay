import { createGitHubAppJwt } from './crypto.mjs'
import { RELAY_VERSION } from './protocol.mjs'

const API_VERSION = '2022-11-28'
const USER_AGENT = `kettu-github-relay/${RELAY_VERSION}`

/** @type {Map<number, { token: string; expiresAtMs: number }>} */
const tokenCache = new Map()

/** @param {string} value */
function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/** @param {string | undefined} raw */
function normalizeApiBase(raw) {
  return String(raw || 'https://api.github.com').trim().replace(/\/+$/, '')
}

/**
 * @param {string} origin
 * @param {string} [suggestedName]
 */
export function renderManifestSetupHtml(origin, suggestedName = 'Kettu Bot Relay') {
  const manifest = {
    name: suggestedName,
    url: origin,
    hook_attributes: {
      url: `${origin}/webhook`,
      active: true,
    },
    redirect_url: `${origin}/setup/callback`,
    public: true,
    default_permissions: {
      issues: 'write',
      pull_requests: 'write',
      checks: 'read',
      actions: 'read',
      metadata: 'read',
    },
    default_events: [
      'issues',
      'issue_comment',
      'pull_request',
      'pull_request_review',
      'pull_request_review_comment',
      'check_run',
      'workflow_run',
    ],
  }

  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Create Kettu GitHub App</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; max-width: 680px; margin: 48px auto; padding: 0 20px; line-height: 1.6; color: #18181b; }
    .card { border: 1px solid #e4e4e7; border-radius: 12px; padding: 24px; background: #fff; }
    .field { margin: 14px 0; display: flex; flex-direction: column; gap: 6px; }
    .field label { font-size: 14px; font-weight: 500; }
    .field input[type="text"] { padding: 8px 10px; border: 1px solid #d4d4d8; border-radius: 8px; font-size: 14px; }
    .check { display: flex; align-items: flex-start; gap: 8px; margin: 12px 0 18px; font-size: 14px; }
    button { background: #18181b; color: #fff; border: 0; border-radius: 8px; padding: 10px 18px; font-size: 15px; cursor: pointer; }
    button:hover { background: #27272a; }
    code { background: #f4f4f5; padding: 2px 6px; border-radius: 4px; font-size: 13px; }
    .muted { color: #52525b; font-size: 13px; }
    .err { color: #dc2626; font-size: 13px; min-height: 18px; }
  </style>
</head>
<body>
  <div class="card">
    <h1>一键创建 GitHub App（Manifest Flow）</h1>
    <p class="muted">无需手动勾选十几个权限。点击下方按钮跳转到 GitHub，确认名称后会自动创建已绑定以下 Webhook 的 GitHub App：</p>
    <p><code>${escapeHtml(`${origin}/webhook`)}</code></p>
    <form id="manifest-form" action="https://github.com/settings/apps/new" method="post">
      <div class="field">
        <label for="org-input">创建到哪个组织（可选，留空则创建在你的个人账号下）</label>
        <input id="org-input" type="text" placeholder="例如：sealos-apps 或 my-org" autocomplete="off" />
        <span class="muted">填写组织名后，App 直接归属该组织（适合组织内部私有使用）。</span>
      </div>
      <label class="check">
        <input id="public-input" type="checkbox" checked />
        <span>允许跨账号 / 组织安装（<code>public: true</code>）。如果仅限单个组织内部安装，可先填写上方组织名并取消勾选。</span>
      </label>
      <div id="err-msg" class="err"></div>
      <input id="manifest-input" type="hidden" name="manifest" value="${escapeHtml(JSON.stringify(manifest))}" />
      <button type="submit">前往 GitHub 创建 App</button>
    </form>
    <p class="muted" style="margin-top:16px">创建完成后将自动回到 <code>/setup/callback</code>，直接把环境变量填回 Sealos 控制台重启即可（Node.js 原生支持 PKCS#1/PKCS#8，无需转换私钥格式）。</p>
  </div>
  <script>
    const form = document.getElementById('manifest-form')
    const orgInput = document.getElementById('org-input')
    const publicInput = document.getElementById('public-input')
    const manifestInput = document.getElementById('manifest-input')
    const errMsg = document.getElementById('err-msg')
    form.addEventListener('submit', (e) => {
      errMsg.textContent = ''
      const org = orgInput.value.trim()
      if (org && !/^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/.test(org)) {
        e.preventDefault()
        errMsg.textContent = '组织名格式不正确（仅允许字母、数字和连字符）。'
        return
      }
      const data = JSON.parse(manifestInput.value)
      data.public = Boolean(publicInput.checked)
      manifestInput.value = JSON.stringify(data)
      form.action = org
        ? 'https://github.com/organizations/' + encodeURIComponent(org) + '/settings/apps/new'
        : 'https://github.com/settings/apps/new'
    })
  </script>
</body>
</html>`
}

/** @param {{ id?: number; slug?: string; webhook_secret?: string; pem?: string }} appData */
export function renderManifestCallbackHtml(appData) {
  const id = escapeHtml(String(appData.id ?? ''))
  const slug = escapeHtml(String(appData.slug ?? ''))
  const hasPem = Boolean(appData.pem)
  const hasSecret = Boolean(appData.webhook_secret)
  const installUrl = slug ? `https://github.com/apps/${encodeURIComponent(String(appData.slug))}/installations/new` : ''

  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>GitHub App Created</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; max-width: 720px; margin: 40px auto; padding: 0 20px; line-height: 1.6; color: #18181b; }
    .card { border: 1px solid #e4e4e7; border-radius: 12px; padding: 24px; }
    pre { background: #18181b; color: #f4f4f5; padding: 14px; border-radius: 8px; overflow-x: auto; font-size: 13px; }
    textarea { width: 100%; min-height: 140px; font-family: ui-monospace, monospace; font-size: 12px; padding: 8px; border-radius: 6px; border: 1px solid #d4d4d8; }
    .warn { background: #fffbeb; border: 1px solid #fde68a; border-radius: 8px; padding: 12px; font-size: 14px; }
  </style>
</head>
<body>
  <div class="card">
    <h1>GitHub App 已创建：${slug || id}</h1>
    <div class="warn"><strong>安全提示：</strong>以下私钥与 Webhook Secret 仅在本页面一次性显示，服务端未将其写入日志或数据库。</div>
    <h3>填入 Sealos App Launchpad 环境变量并重启</h3>
    <pre>APP_SLUG=${slug}
GITHUB_APP_ID=${id}
GITHUB_WEBHOOK_SECRET=&lt;粘贴下方 Webhook Secret&gt;
# 私钥三选一（推荐挂载文件）：
GITHUB_APP_PRIVATE_KEY_FILE=/etc/secrets/github-app.pem
# 或 GITHUB_APP_PRIVATE_KEY_B64=&lt;单行 Base64&gt;
# 或 GITHUB_APP_PRIVATE_KEY=&lt;PEM，换行可用 \\n 代替&gt;</pre>
    ${hasSecret ? `<h3>Webhook Secret</h3><textarea readonly>${escapeHtml(appData.webhook_secret ?? '')}</textarea>` : ''}
    ${hasPem ? `<h3>Private Key (PEM — 直接可用，无需转格式)</h3><textarea readonly>${escapeHtml(appData.pem ?? '')}</textarea>` : ''}
    ${installUrl ? `<p style="margin-top:20px"><a href="${escapeHtml(installUrl)}">下一步：安装 GitHub App 到目标仓库 →</a></p>` : ''}
  </div>
</body>
</html>`
}

/**
 * @param {string} code
 * @param {string} [apiBase]
 */
export async function exchangeManifestCode(code, apiBase) {
  const base = normalizeApiBase(apiBase)
  const res = await fetch(`${base}/app-manifests/${encodeURIComponent(code)}/conversions`, {
    method: 'POST',
    headers: {
      accept: 'application/vnd.github+json',
      'x-github-api-version': API_VERSION,
      'user-agent': USER_AGENT,
    },
  })
  if (!res.ok) throw new Error(`Manifest conversion failed (HTTP ${res.status}).`)
  return await res.json()
}

/**
 * @param {{ appId: string; privateKeyPem: string; installationId: number; apiBase?: string }} params
 */
export async function getInstallationToken({ appId, privateKeyPem, installationId, apiBase }) {
  const cached = tokenCache.get(installationId)
  if (cached && cached.expiresAtMs - Date.now() > 5 * 60_000) {
    return cached.token
  }
  const base = normalizeApiBase(apiBase)
  const jwt = createGitHubAppJwt(appId, privateKeyPem)
  const res = await fetch(`${base}/app/installations/${installationId}/access_tokens`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${jwt}`,
      accept: 'application/vnd.github+json',
      'x-github-api-version': API_VERSION,
      'user-agent': USER_AGENT,
    },
  })
  if (!res.ok) {
    throw new Error(`Failed to mint installation token for ${installationId} (HTTP ${res.status}).`)
  }
  const data = await res.json()
  if (!data.token) throw new Error('GitHub returned empty installation token.')
  const expiresAtMs = data.expires_at ? Date.parse(data.expires_at) : Date.now() + 55 * 60_000
  tokenCache.set(installationId, { token: data.token, expiresAtMs })
  return data.token
}

/**
 * @param {{ appId: string; privateKeyPem: string; apiBase?: string }} params
 */
export async function listAppInstallations({ appId, privateKeyPem, apiBase }) {
  const base = normalizeApiBase(apiBase)
  const jwt = createGitHubAppJwt(appId, privateKeyPem)
  const res = await fetch(`${base}/app/installations?per_page=50`, {
    headers: {
      authorization: `Bearer ${jwt}`,
      accept: 'application/vnd.github+json',
      'x-github-api-version': API_VERSION,
      'user-agent': USER_AGENT,
    },
  })
  if (!res.ok) {
    throw new Error(`Failed to list installations (HTTP ${res.status}).`)
  }
  const list = await res.json()
  const results = []
  for (const item of list) {
    let repositories = []
    try {
      const token = await getInstallationToken({ appId, privateKeyPem, installationId: item.id, apiBase: base })
      const reposRes = await fetch(`${base}/installation/repositories?per_page=100`, {
        headers: {
          authorization: `Bearer ${token}`,
          accept: 'application/vnd.github+json',
          'x-github-api-version': API_VERSION,
          'user-agent': USER_AGENT,
        },
      })
      if (reposRes.ok) {
        const reposData = await reposRes.json()
        repositories = (reposData.repositories ?? [])
          .map((r) => (typeof r.full_name === 'string' ? r.full_name : ''))
          .filter(Boolean)
      }
    } catch {
      repositories = []
    }
    results.push({
      installationId: item.id,
      accountLogin: item.account?.login ?? 'unknown',
      accountType: item.account?.type ?? 'User',
      repositorySelection: item.repository_selection ?? 'selected',
      repositories,
    })
  }
  return results
}

/**
 * @param {{ appId: string; privateKeyPem: string; installationId: number; repo: string; number: number; body: string; apiBase?: string }} params
 */
export async function postAppComment({ appId, privateKeyPem, installationId, repo, number, body, apiBase }) {
  const base = normalizeApiBase(apiBase)
  const token = await getInstallationToken({ appId, privateKeyPem, installationId, apiBase: base })
  const res = await fetch(`${base}/repos/${repo}/issues/${number}/comments`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      accept: 'application/vnd.github+json',
      'x-github-api-version': API_VERSION,
      'user-agent': USER_AGENT,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ body }),
  })
  if (!res.ok) {
    throw new Error(`GitHub comment POST failed (${repo}#${number}, HTTP ${res.status}).`)
  }
}

export const ALLOWED_REACTIONS = new Set(['+1', '-1', 'laugh', 'confused', 'heart', 'hooray', 'rocket', 'eyes'])

/**
 * Adds a GitHub emoji reaction to an issue or comment.
 * @param {{ appId: string; privateKeyPem: string; installationId: number; repo: string; number: number; commentId?: number | null; content: string; apiBase?: string }} params
 */
export async function addAppReaction({ appId, privateKeyPem, installationId, repo, number, commentId, content, apiBase }) {
  const emoji = String(content ?? '').trim()
  if (!ALLOWED_REACTIONS.has(emoji)) {
    throw new Error(`Unsupported GitHub reaction: ${emoji}`)
  }
  const base = normalizeApiBase(apiBase)
  const token = await getInstallationToken({ appId, privateKeyPem, installationId, apiBase: base })
  const path = commentId
    ? `/repos/${repo}/issues/comments/${commentId}/reactions`
    : `/repos/${repo}/issues/${number}/reactions`
  const res = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      accept: 'application/vnd.github+json',
      'x-github-api-version': API_VERSION,
      'user-agent': USER_AGENT,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ content: emoji }),
  })
  if (!res.ok) {
    throw new Error(`GitHub ${emoji} reaction failed (${repo}#${number}, HTTP ${res.status}).`)
  }
}

/**
 * Removes this GitHub App bot's own previous reaction(s) matching `content` from an issue or comment.
 * Never touches reactions added by human users or other bots.
 * @param {{ appId: string; privateKeyPem: string; installationId: number; repo: string; number: number; commentId?: number | null; content: string; appSlug?: string | null; apiBase?: string }} params
 */
export async function removeAppReaction({ appId, privateKeyPem, installationId, repo, number, commentId, content, appSlug, apiBase }) {
  const emoji = String(content ?? '').trim()
  if (!ALLOWED_REACTIONS.has(emoji)) return
  const base = normalizeApiBase(apiBase)
  const token = await getInstallationToken({ appId, privateKeyPem, installationId, apiBase: base })
  const path = commentId
    ? `/repos/${repo}/issues/comments/${commentId}/reactions`
    : `/repos/${repo}/issues/${number}/reactions`
  const listRes = await fetch(`${base}${path}?per_page=100`, {
    method: 'GET',
    headers: {
      authorization: `Bearer ${token}`,
      accept: 'application/vnd.github+json',
      'x-github-api-version': API_VERSION,
      'user-agent': USER_AGENT,
    },
  })
  if (!listRes.ok) return
  const items = await listRes.json().catch(() => [])
  if (!Array.isArray(items)) return
  const expectedLogin = appSlug ? `${appSlug}[bot]`.toLowerCase() : null
  for (const item of items) {
    if (!item || item.content !== emoji || !item.id) continue
    const login = String(item.user?.login ?? '').toLowerCase()
    const isSelf = expectedLogin ? login === expectedLogin : item.user?.type === 'Bot'
    if (!isSelf) continue
    await fetch(`${base}${path}/${item.id}`, {
      method: 'DELETE',
      headers: {
        authorization: `Bearer ${token}`,
        accept: 'application/vnd.github+json',
        'x-github-api-version': API_VERSION,
        'user-agent': USER_AGENT,
      },
    }).catch(() => {})
  }
}

/**
 * Backwards-compatible helper for adding an `eyes` reaction.
 * @param {{ appId: string; privateKeyPem: string; installationId: number; repo: string; number: number; commentId?: number | null; apiBase?: string }} params
 */
export async function addAppEyesReaction(params) {
  return addAppReaction({ ...params, content: 'eyes' })
}

const GITHUB_LOGIN_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/
const MAX_ISSUE_OP_ITEMS = 10

/** @param {unknown} raw @returns {string[]} */
export function sanitizeAssignees(raw) {
  if (!Array.isArray(raw)) return []
  /** @type {string[]} */
  const out = []
  const seen = new Set()
  for (const item of raw) {
    const login = String(item ?? '').trim().replace(/^@+/, '')
    if (!GITHUB_LOGIN_PATTERN.test(login)) continue
    const lower = login.toLowerCase()
    if (seen.has(lower)) continue
    seen.add(lower)
    out.push(login)
    if (out.length >= MAX_ISSUE_OP_ITEMS) break
  }
  return out
}

/** @param {unknown} raw @returns {string[]} */
export function sanitizeLabels(raw) {
  if (!Array.isArray(raw)) return []
  /** @type {string[]} */
  const out = []
  const seen = new Set()
  for (const item of raw) {
    const name = String(item ?? '').replace(/[\r\n\t]+/g, ' ').trim()
    if (!name || name.length > 50) continue
    const lower = name.toLowerCase()
    if (seen.has(lower)) continue
    seen.add(lower)
    out.push(name)
    if (out.length >= MAX_ISSUE_OP_ITEMS) break
  }
  return out
}

/**
 * Adds one or more assignees to an issue or pull request as the GitHub App bot.
 * @param {{ appId: string; privateKeyPem: string; installationId: number; repo: string; number: number; assignees: string[]; apiBase?: string }} params
 */
export async function addAppAssignees({ appId, privateKeyPem, installationId, repo, number, assignees, apiBase }) {
  const clean = sanitizeAssignees(assignees)
  if (clean.length === 0) return []
  const base = normalizeApiBase(apiBase)
  const token = await getInstallationToken({ appId, privateKeyPem, installationId, apiBase: base })
  const res = await fetch(`${base}/repos/${repo}/issues/${number}/assignees`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      accept: 'application/vnd.github+json',
      'content-type': 'application/json',
      'x-github-api-version': API_VERSION,
      'user-agent': USER_AGENT,
    },
    body: JSON.stringify({ assignees: clean }),
  })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`Add assignees failed (HTTP ${res.status}): ${text.slice(0, 200)}`)
  }
  return clean
}

/**
 * Removes one or more assignees from an issue or pull request as the GitHub App bot.
 * @param {{ appId: string; privateKeyPem: string; installationId: number; repo: string; number: number; assignees: string[]; apiBase?: string }} params
 */
export async function removeAppAssignees({ appId, privateKeyPem, installationId, repo, number, assignees, apiBase }) {
  const clean = sanitizeAssignees(assignees)
  if (clean.length === 0) return []
  const base = normalizeApiBase(apiBase)
  const token = await getInstallationToken({ appId, privateKeyPem, installationId, apiBase: base })
  const res = await fetch(`${base}/repos/${repo}/issues/${number}/assignees`, {
    method: 'DELETE',
    headers: {
      authorization: `Bearer ${token}`,
      accept: 'application/vnd.github+json',
      'content-type': 'application/json',
      'x-github-api-version': API_VERSION,
      'user-agent': USER_AGENT,
    },
    body: JSON.stringify({ assignees: clean }),
  })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`Remove assignees failed (HTTP ${res.status}): ${text.slice(0, 200)}`)
  }
  return clean
}

/**
 * Requests one or more reviewers on a pull request as the GitHub App bot.
 * @param {{ appId: string; privateKeyPem: string; installationId: number; repo: string; number: number; reviewers: string[]; apiBase?: string }} params
 */
export async function addAppReviewers({ appId, privateKeyPem, installationId, repo, number, reviewers, apiBase }) {
  const clean = sanitizeAssignees(reviewers)
  if (clean.length === 0) return []
  const base = normalizeApiBase(apiBase)
  const token = await getInstallationToken({ appId, privateKeyPem, installationId, apiBase: base })
  const res = await fetch(`${base}/repos/${repo}/pulls/${number}/requested_reviewers`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      accept: 'application/vnd.github+json',
      'content-type': 'application/json',
      'x-github-api-version': API_VERSION,
      'user-agent': USER_AGENT,
    },
    body: JSON.stringify({ reviewers: clean }),
  })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`Add reviewers failed (HTTP ${res.status}): ${text.slice(0, 200)}`)
  }
  return clean
}

/**
 * Removes one or more requested reviewers from a pull request as the GitHub App bot.
 * @param {{ appId: string; privateKeyPem: string; installationId: number; repo: string; number: number; reviewers: string[]; apiBase?: string }} params
 */
export async function removeAppReviewers({ appId, privateKeyPem, installationId, repo, number, reviewers, apiBase }) {
  const clean = sanitizeAssignees(reviewers)
  if (clean.length === 0) return []
  const base = normalizeApiBase(apiBase)
  const token = await getInstallationToken({ appId, privateKeyPem, installationId, apiBase: base })
  const res = await fetch(`${base}/repos/${repo}/pulls/${number}/requested_reviewers`, {
    method: 'DELETE',
    headers: {
      authorization: `Bearer ${token}`,
      accept: 'application/vnd.github+json',
      'content-type': 'application/json',
      'x-github-api-version': API_VERSION,
      'user-agent': USER_AGENT,
    },
    body: JSON.stringify({ reviewers: clean }),
  })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`Remove reviewers failed (HTTP ${res.status}): ${text.slice(0, 200)}`)
  }
  return clean
}

/**
 * Adds one or more labels to an issue or pull request as the GitHub App bot.
 * @param {{ appId: string; privateKeyPem: string; installationId: number; repo: string; number: number; labels: string[]; apiBase?: string }} params
 */
export async function addAppLabels({ appId, privateKeyPem, installationId, repo, number, labels, apiBase }) {
  const clean = sanitizeLabels(labels)
  if (clean.length === 0) return []
  const base = normalizeApiBase(apiBase)
  const token = await getInstallationToken({ appId, privateKeyPem, installationId, apiBase: base })
  const res = await fetch(`${base}/repos/${repo}/issues/${number}/labels`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      accept: 'application/vnd.github+json',
      'content-type': 'application/json',
      'x-github-api-version': API_VERSION,
      'user-agent': USER_AGENT,
    },
    body: JSON.stringify({ labels: clean }),
  })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`Add labels failed (HTTP ${res.status}): ${text.slice(0, 200)}`)
  }
  return clean
}

/**
 * Removes one or more labels from an issue or pull request as the GitHub App bot.
 * Treats HTTP 404 (label not currently on the issue) as idempotent success.
 * @param {{ appId: string; privateKeyPem: string; installationId: number; repo: string; number: number; labels: string[]; apiBase?: string }} params
 */
export async function removeAppLabels({ appId, privateKeyPem, installationId, repo, number, labels, apiBase }) {
  const clean = sanitizeLabels(labels)
  if (clean.length === 0) return []
  const base = normalizeApiBase(apiBase)
  const token = await getInstallationToken({ appId, privateKeyPem, installationId, apiBase: base })
  for (const label of clean) {
    const res = await fetch(`${base}/repos/${repo}/issues/${number}/labels/${encodeURIComponent(label)}`, {
      method: 'DELETE',
      headers: {
        authorization: `Bearer ${token}`,
        accept: 'application/vnd.github+json',
        'x-github-api-version': API_VERSION,
        'user-agent': USER_AGENT,
      },
    })
    if (!res.ok && res.status !== 404) {
      const text = await res.text().catch(() => '')
      throw new Error(`Remove label "${label}" failed (HTTP ${res.status}): ${text.slice(0, 200)}`)
    }
  }
  return clean
}

/**
 * Exchanges a GitHub OAuth authorization code for a short-lived user access token.
 * @param {{ clientId: string; clientSecret: string; code: string; redirectUri: string; oauthBase?: string }} params
 */
export async function exchangeOAuthCode({ clientId, clientSecret, code, redirectUri, oauthBase = 'https://github.com' }) {
  const base = String(oauthBase).replace(/\/+$/, '')
  const res = await fetch(`${base}/login/oauth/access_token`, {
    method: 'POST',
    headers: {
      accept: 'application/json',
      'content-type': 'application/json',
      'user-agent': USER_AGENT,
    },
    body: JSON.stringify({
      client_id: clientId,
      client_secret: clientSecret,
      code,
      redirect_uri: redirectUri,
    }),
  })
  if (!res.ok) {
    throw new Error(`GitHub OAuth token exchange failed (HTTP ${res.status}).`)
  }
  const data = await res.json()
  if (!data.access_token) {
    throw new Error(data.error_description || data.error || 'GitHub OAuth returned no access_token.')
  }
  return String(data.access_token)
}

/**
 * Fetches the authenticated GitHub user's immutable numeric id and login.
 * @param {{ accessToken: string; apiBase?: string }} params
 */
export async function fetchGitHubUser({ accessToken, apiBase }) {
  const base = normalizeApiBase(apiBase)
  const res = await fetch(`${base}/user`, {
    headers: {
      authorization: `Bearer ${accessToken}`,
      accept: 'application/vnd.github+json',
      'x-github-api-version': API_VERSION,
      'user-agent': USER_AGENT,
    },
  })
  if (!res.ok) {
    throw new Error(`Failed to fetch GitHub user profile (HTTP ${res.status}).`)
  }
  const data = await res.json()
  if (data.id === undefined || !data.login) {
    throw new Error('GitHub user response missing id or login.')
  }
  return { id: String(data.id), login: String(data.login) }
}

/**
 * Lists the GitHub App installations and repositories accessible to a specific user's OAuth token.
 * Enforces true multi-tenant isolation so users only receive events for repos they can access.
 * @param {{ accessToken: string; apiBase?: string }} params
 */
export async function listUserAccessibleRepos({ accessToken, apiBase }) {
  const base = normalizeApiBase(apiBase)
  const instRes = await fetch(`${base}/user/installations?per_page=100`, {
    headers: {
      authorization: `Bearer ${accessToken}`,
      accept: 'application/vnd.github+json',
      'x-github-api-version': API_VERSION,
      'user-agent': USER_AGENT,
    },
  })
  if (!instRes.ok) {
    return { installationIds: [], repos: [] }
  }
  const instData = await instRes.json()
  const installations = Array.isArray(instData.installations) ? instData.installations : []
  /** @type {number[]} */
  const installationIds = []
  /** @type {string[]} */
  const repos = []

  for (const inst of installations) {
    const id = Number(inst?.id ?? 0)
    if (!Number.isFinite(id) || id <= 0) continue
    installationIds.push(id)
    try {
      const reposRes = await fetch(`${base}/user/installations/${id}/repositories?per_page=100`, {
        headers: {
          authorization: `Bearer ${accessToken}`,
          accept: 'application/vnd.github+json',
          'x-github-api-version': API_VERSION,
          'user-agent': USER_AGENT,
        },
      })
      if (!reposRes.ok) continue
      const reposData = await reposRes.json()
      for (const r of reposData.repositories ?? []) {
        if (typeof r?.full_name === 'string' && r.full_name.trim()) {
          repos.push(r.full_name.trim().toLowerCase())
        }
      }
    } catch {
      // Skip inaccessible installation repositories.
    }
  }
  return {
    installationIds: [...new Set(installationIds)],
    repos: [...new Set(repos)],
  }
}

/** @param {{ ok: boolean; title: string; detail: string }} params */
export function renderOAuthResultHtml({ ok, title, detail }) {
  const accent = ok ? '#16a34a' : '#dc2626'
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeHtml(title)}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; max-width: 520px; margin: 72px auto; padding: 0 20px; color: #18181b; line-height: 1.6; }
    .card { border: 1px solid #e4e4e7; border-radius: 14px; padding: 28px; background: #fff; text-align: center; }
    h1 { font-size: 20px; margin: 0 0 8px; color: ${accent}; }
    p { color: #52525b; font-size: 14px; margin: 0; }
  </style>
</head>
<body>
  <div class="card">
    <h1>${escapeHtml(title)}</h1>
    <p>${escapeHtml(detail)}</p>
  </div>
</body>
</html>`
}
