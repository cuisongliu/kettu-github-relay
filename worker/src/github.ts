import { createGitHubAppJwt } from './crypto.ts'
import { RELAY_VERSION } from './protocol.ts'

const GITHUB_API = 'https://api.github.com'
const API_VERSION = '2022-11-28'
const USER_AGENT = `kettu-github-relay/${RELAY_VERSION}`

export interface GitHubInstallationSummary {
  installationId: number
  accountLogin: string
  accountType: string
  repositorySelection: string
  repositories: string[]
}

interface CachedToken {
  token: string
  expiresAtMs: number
}

const tokenCache = new Map<number, CachedToken>()

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/**
 * Builds the HTML page for one-click GitHub App creation via the Manifest flow.
 */
export function renderManifestSetupHtml(origin: string, suggestedName = 'Kettu Bot Relay'): string {
  const manifest = {
    name: suggestedName,
    url: origin,
    hook_attributes: {
      url: `${origin}/webhook`,
      active: true,
    },
    redirect_url: `${origin}/setup/callback`,
    public: false,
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

  const manifestJson = escapeHtml(JSON.stringify(manifest))
  const webhookUrl = escapeHtml(`${origin}/webhook`)

  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Create Kettu GitHub App</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; max-width: 680px; margin: 48px auto; padding: 0 20px; line-height: 1.6; color: #18181b; }
    .card { border: 1px solid #e4e4e7; border-radius: 12px; padding: 24px; background: #fff; }
    button { background: #18181b; color: #fff; border: 0; border-radius: 8px; padding: 10px 18px; font-size: 15px; cursor: pointer; }
    button:hover { background: #27272a; }
    code { background: #f4f4f5; padding: 2px 6px; border-radius: 4px; font-size: 13px; }
    .muted { color: #52525b; font-size: 14px; }
  </style>
</head>
<body>
  <div class="card">
    <h1>一键创建 GitHub App（Manifest Flow）</h1>
    <p class="muted">无需手动勾选十几个权限。点击下方按钮跳转到 GitHub，确认名称后会自动创建已绑定以下 Webhook 的私有 App：</p>
    <p><code>${webhookUrl}</code></p>
    <form action="https://github.com/settings/apps/new" method="post">
      <input type="hidden" name="manifest" value="${manifestJson}" />
      <button type="submit">前往 GitHub 创建 App</button>
    </form>
    <p class="muted" style="margin-top:16px">创建完成后将自动回到 <code>/setup/callback</code>，按页面指引执行 <code>scripts/convert-pem.sh</code> 并写入 Cloudflare Worker Secrets。</p>
  </div>
</body>
</html>`
}

/**
 * Renders the manifest callback result safely without logging credentials server-side.
 */
export function renderManifestCallbackHtml(appData: {
  id?: number
  slug?: string
  webhook_secret?: string
  pem?: string
}): string {
  const id = escapeHtml(String(appData.id ?? ''))
  const slug = escapeHtml(String(appData.slug ?? ''))
  const hasPem = Boolean(appData.pem)
  const hasSecret = Boolean(appData.webhook_secret)
  const installUrl = slug ? `https://github.com/apps/${encodeURIComponent(slug)}/installations/new` : ''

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
    <div class="warn"><strong>安全提示：</strong>以下私钥与 Webhook Secret 仅在本页面一次性显示，Worker 未将其写入日志或数据库。请立刻写入 Cloudflare Secrets。</div>
    <h3>1. 写入环境变量与 Secrets</h3>
    <pre>npx wrangler secret put GITHUB_APP_ID        # 输入: ${id}
npx wrangler secret put GITHUB_WEBHOOK_SECRET # 粘贴下方 Webhook Secret
# 将下方私钥保存为 app.pem 后转换格式（Web Crypto 需 PKCS#8）：
./scripts/convert-pem.sh app.pem app.pkcs8.pem
npx wrangler secret put GITHUB_APP_PRIVATE_KEY &lt; app.pkcs8.pem
rm -f app.pem app.pkcs8.pem</pre>
    <h3>2. 同步 App Slug 到 wrangler.jsonc</h3>
    <pre>"vars": { "APP_SLUG": "${slug}" }</pre>
    ${hasSecret ? `<h3>Webhook Secret</h3><textarea readonly>${escapeHtml(appData.webhook_secret ?? '')}</textarea>` : ''}
    ${hasPem ? `<h3>Private Key (PKCS#1 PEM)</h3><textarea readonly>${escapeHtml(appData.pem ?? '')}</textarea>` : ''}
    ${installUrl ? `<p style="margin-top:20px"><a href="${escapeHtml(installUrl)}">下一步：安装 GitHub App 到目标仓库 →</a></p>` : ''}
  </div>
</body>
</html>`
}

export async function exchangeManifestCode(code: string): Promise<{
  id?: number
  slug?: string
  webhook_secret?: string
  pem?: string
}> {
  const res = await fetch(`${GITHUB_API}/app-manifests/${encodeURIComponent(code)}/conversions`, {
    method: 'POST',
    headers: {
      accept: 'application/vnd.github+json',
      'x-github-api-version': API_VERSION,
      'user-agent': USER_AGENT,
    },
  })
  if (!res.ok) {
    throw new Error(`Manifest conversion failed (HTTP ${res.status}).`)
  }
  return (await res.json()) as {
    id?: number
    slug?: string
    webhook_secret?: string
    pem?: string
  }
}

export async function getInstallationToken(
  appId: string,
  privateKeyPem: string,
  installationId: number,
): Promise<string> {
  const cached = tokenCache.get(installationId)
  if (cached && cached.expiresAtMs - Date.now() > 5 * 60_000) {
    return cached.token
  }
  const jwt = await createGitHubAppJwt(appId, privateKeyPem)
  const res = await fetch(`${GITHUB_API}/app/installations/${installationId}/access_tokens`, {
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
  const data = (await res.json()) as { token?: string; expires_at?: string }
  if (!data.token) throw new Error('GitHub returned empty installation token.')
  const expiresAtMs = data.expires_at ? Date.parse(data.expires_at) : Date.now() + 55 * 60_000
  tokenCache.set(installationId, { token: data.token, expiresAtMs })
  return data.token
}

export async function listAppInstallations(
  appId: string,
  privateKeyPem: string,
): Promise<GitHubInstallationSummary[]> {
  const jwt = await createGitHubAppJwt(appId, privateKeyPem)
  const res = await fetch(`${GITHUB_API}/app/installations?per_page=50`, {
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
  const list = (await res.json()) as Array<{
    id: number
    account?: { login?: string; type?: string }
    repository_selection?: string
  }>
  const results: GitHubInstallationSummary[] = []
  for (const item of list) {
    let repositories: string[] = []
    try {
      const token = await getInstallationToken(appId, privateKeyPem, item.id)
      const reposRes = await fetch(`${GITHUB_API}/installation/repositories?per_page=100`, {
        headers: {
          authorization: `Bearer ${token}`,
          accept: 'application/vnd.github+json',
          'x-github-api-version': API_VERSION,
          'user-agent': USER_AGENT,
        },
      })
      if (reposRes.ok) {
        const reposData = (await reposRes.json()) as { repositories?: Array<{ full_name?: string }> }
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

export async function postAppComment(params: {
  appId: string
  privateKeyPem: string
  installationId: number
  repo: string
  number: number
  body: string
}): Promise<void> {
  const token = await getInstallationToken(params.appId, params.privateKeyPem, params.installationId)
  const res = await fetch(`${GITHUB_API}/repos/${params.repo}/issues/${params.number}/comments`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      accept: 'application/vnd.github+json',
      'x-github-api-version': API_VERSION,
      'user-agent': USER_AGENT,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ body: params.body }),
  })
  if (!res.ok) {
    throw new Error(`GitHub comment POST failed (${params.repo}#${params.number}, HTTP ${res.status}).`)
  }
}

export async function addAppEyesReaction(params: {
  appId: string
  privateKeyPem: string
  installationId: number
  repo: string
  number: number
  commentId?: number | null
}): Promise<void> {
  const token = await getInstallationToken(params.appId, params.privateKeyPem, params.installationId)
  const path = params.commentId
    ? `/repos/${params.repo}/issues/comments/${params.commentId}/reactions`
    : `/repos/${params.repo}/issues/${params.number}/reactions`
  const res = await fetch(`${GITHUB_API}${path}`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      accept: 'application/vnd.github+json',
      'x-github-api-version': API_VERSION,
      'user-agent': USER_AGENT,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ content: 'eyes' }),
  })
  if (!res.ok) {
    throw new Error(`GitHub eyes reaction failed (${params.repo}#${params.number}, HTTP ${res.status}).`)
  }
}
