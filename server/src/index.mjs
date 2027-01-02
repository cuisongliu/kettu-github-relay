import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { WebSocketServer } from 'ws'
import {
  randomToken,
  sha256Hex,
  timingSafeEqualString,
  verifyBearerToken,
  verifyGitHubSignature,
  verifySetupAuth,
} from './crypto.mjs'
import {
  ALLOWED_REACTIONS,
  addAppAssignees,
  addAppLabels,
  addAppReaction,
  addAppReviewers,
  removeAppAssignees,
  removeAppLabels,
  removeAppReaction,
  removeAppReviewers,
  exchangeManifestCode,
  exchangeOAuthCode,
  fetchGitHubUser,
  listAppInstallations,
  listUserAccessibleRepos,
  postAppComment,
  renderManifestCallbackHtml,
  renderManifestSetupHtml,
  renderOAuthResultHtml,
} from './github.mjs'
import { renderLandingPageHtml } from './landing.mjs'
import { compactWebhookEvent, normalizeRepo, RELAY_VERSION } from './protocol.mjs'
import { RelayHub, RelayStore } from './store.mjs'

const MAX_HTTP_BODY_BYTES = 2 * 1024 * 1024
const MAX_WS_PAYLOAD_BYTES = 256 * 1024

/**
 * Loads the GitHub App private key PEM from one of:
 * 1. `GITHUB_APP_PRIVATE_KEY_FILE` (recommended for K8s / Sealos mounted Secret/ConfigMap files)
 * 2. `GITHUB_APP_PRIVATE_KEY_B64` (single-line Base64 encoded PEM)
 * 3. `GITHUB_APP_PRIVATE_KEY` (raw PEM or `\n`-escaped single-line PEM)
 * @param {NodeJS.ProcessEnv} env
 */
export function resolvePrivateKeyPem(env) {
  const keyFile = String(env.GITHUB_APP_PRIVATE_KEY_FILE || '').trim()
  if (keyFile) {
    try {
      return fs.readFileSync(keyFile, 'utf8')
    } catch (err) {
      throw new Error(
        `Failed to read GITHUB_APP_PRIVATE_KEY_FILE "${keyFile}": ${err instanceof Error ? err.message : String(err)}`,
      )
    }
  }
  const keyB64 = String(env.GITHUB_APP_PRIVATE_KEY_B64 || '').trim()
  if (keyB64) {
    return Buffer.from(keyB64, 'base64').toString('utf8')
  }
  return String(env.GITHUB_APP_PRIVATE_KEY || '')
}

function readConfig(env = process.env) {
  return {
    port: Number(env.PORT || 8080),
    host: env.HOST || '0.0.0.0',
    dataDir: env.DATA_DIR || '/data',
    publicOrigin: String(env.PUBLIC_URL || '').trim().replace(/\/+$/, ''),
    relayAuthToken: String(env.RELAY_AUTH_TOKEN || '').trim(),
    appId: String(env.GITHUB_APP_ID || '').trim(),
    privateKeyPem: resolvePrivateKeyPem(env),
    webhookSecret: String(env.GITHUB_WEBHOOK_SECRET || '').trim(),
    clientId: String(env.GITHUB_APP_CLIENT_ID || '').trim(),
    clientSecret: String(env.GITHUB_APP_CLIENT_SECRET || '').trim(),
    appSlug: String(env.APP_SLUG || '').trim(),
    githubApiBase: String(env.GITHUB_API_BASE || 'https://api.github.com').trim().replace(/\/+$/, ''),
    githubOAuthBase: String(env.GITHUB_OAUTH_BASE || 'https://github.com').trim().replace(/\/+$/, ''),
    ownerGithubIds: new Set(
      String(env.OWNER_GITHUB_IDS || '')
        .split(/[,\s]+/)
        .map((s) => s.trim())
        .filter((s) => /^\d+$/.test(s)),
    ),
  }
}

/** @param {http.ServerResponse} res @param {number} status @param {unknown} payload */
function sendJson(res, status, payload) {
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
  })
  res.end(body)
}

/** @param {http.ServerResponse} res @param {number} status @param {string} html @param {Record<string, string>} [extraHeaders] */
function sendHtml(res, status, html, extraHeaders = {}) {
  res.writeHead(status, {
    'content-type': 'text/html; charset=utf-8',
    'content-length': Buffer.byteLength(html),
    ...extraHeaders,
  })
  res.end(html)
}

/** @param {http.IncomingMessage} req */
function readRawBody(req) {
  return new Promise((resolve, reject) => {
    /** @type {Buffer[]} */
    const chunks = []
    let total = 0
    req.on('data', (chunk) => {
      total += chunk.length
      if (total > MAX_HTTP_BODY_BYTES) {
        reject(new Error('Request body too large'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks)))
    req.on('error', reject)
  })
}

/** @param {http.IncomingMessage} req @param {ReturnType<typeof readConfig>} config */
function resolveOrigin(req, config) {
  if (config.publicOrigin) return config.publicOrigin
  const proto = String(req.headers['x-forwarded-proto'] || 'https').split(',')[0].trim()
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'localhost').split(',')[0].trim()
  return `${proto}://${host}`
}

/** @param {ReturnType<typeof readConfig>} config */
function isAppConfigured(config) {
  return Boolean(config.appId && config.privateKeyPem && config.webhookSecret)
}

/** @param {ReturnType<typeof readConfig>} config */
function isOAuthConfigured(config) {
  return Boolean(config.clientId && config.clientSecret)
}

/**
 * Extracts raw Bearer token from an Authorization header.
 * @param {string | undefined | null} authHeader
 */
function extractBearer(authHeader) {
  if (!authHeader) return ''
  const match = /^Bearer\s+(.+)$/i.exec(String(authHeader).trim())
  return match ? match[1].trim() : ''
}

/**
 * Resolves the authenticated principal (operator static token OR scoped per-user OAuth session).
 * @param {string | undefined | null} authHeader
 * @param {ReturnType<typeof readConfig>} config
 * @param {RelayStore} store
 */
function resolvePrincipal(authHeader, config, store) {
  if (verifyBearerToken(authHeader, config.relayAuthToken)) {
    return {
      isOperator: true,
      githubId: null,
      githubLogin: 'operator',
      allowedInstallations: new Set(),
      allowedRepos: new Set(),
    }
  }
  const raw = extractBearer(authHeader)
  if (!raw || !raw.startsWith('kgr_')) return null
  const session = store.verifyAuthTokenHash(sha256Hex(raw))
  if (!session) return null
  return {
    isOperator: false,
    githubId: session.githubId,
    githubLogin: session.githubLogin,
    allowedInstallations: session.allowedInstallations,
    allowedRepos: session.allowedRepos,
  }
}

/**
 * Filters GitHub App installations to only the repos/installations a principal may access.
 * @param {Array<{ installationId: number; accountLogin: string; accountType: string; repositorySelection: string; repositories: string[] }>} installations
 * @param {ReturnType<typeof resolvePrincipal>} principal
 */
function filterInstallationsForPrincipal(installations, principal) {
  if (!principal || principal.isOperator) return installations
  return installations
    .filter((inst) => principal.allowedInstallations.has(inst.installationId) || inst.repositories.some((r) => principal.allowedRepos.has(r.toLowerCase())))
    .map((inst) => ({
      ...inst,
      repositories: inst.repositories.filter((r) => principal.allowedRepos.has(r.toLowerCase())),
    }))
    .filter((inst) => inst.repositories.length > 0)
}

/** @param {ReturnType<typeof readConfig>} config */
function buildInstallUrl(config) {
  return config.appSlug ? `https://github.com/apps/${encodeURIComponent(config.appSlug)}/installations/new` : null
}

/**
 * Creates the HTTP + WebSocket relay server (exported for integration tests).
 * @param {{ env?: NodeJS.ProcessEnv; dbPath?: string }} [options]
 */
export function createRelayServer(options = {}) {
  const config = readConfig(options.env ?? process.env)
  const dbPath = options.dbPath ?? path.join(config.dataDir, 'relay.db')
  const store = new RelayStore(dbPath)
  const hub = new RelayHub(store)
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_WS_PAYLOAD_BYTES })

  wss.on('connection', (ws, _req, identity) => {
    hub.register(ws, identity)

    ws.on('message', async (raw) => {
      let data
      try {
        data = JSON.parse(raw.toString('utf8'))
      } catch {
        return
      }
      if (data?.type === 'ping') {
        ws.send(JSON.stringify({ type: 'pong', ts: Date.now() }))
        return
      }
      if (data?.type === 'hello') {
        hub.handleHello(ws, data)
        return
      }
      if (data?.type === 'ack' && typeof data.deliveryId === 'string') {
        store.ack(data.deliveryId, data.status === 'accepted')
        return
      }
      if (data?.type === 'reply') {
        const deliveryId = typeof data.deliveryId === 'string' ? data.deliveryId : ''
        const repo = normalizeRepo(typeof data.repo === 'string' ? data.repo : '')
        const num = Number(data.number ?? 0)
        const installationId = Number(data.installationId ?? 0)
        if (!repo || !Number.isFinite(num) || num <= 0 || !installationId) {
          ws.send(JSON.stringify({ type: 'reply_result', deliveryId, ok: false, error: 'Invalid reply target or installationId' }))
          return
        }
        if (!identity.isOperator && !identity.allowedRepos.has(repo.toLowerCase())) {
          ws.send(JSON.stringify({ type: 'reply_result', deliveryId, ok: false, error: 'Forbidden: repository not accessible to this session' }))
          return
        }
        if (!config.appId || !config.privateKeyPem) {
          ws.send(JSON.stringify({ type: 'reply_result', deliveryId, ok: false, error: 'GitHub App credentials not configured on server' }))
          return
        }
        try {
          const reqReaction = typeof data.reaction === 'string' ? data.reaction.trim() : ''
          const replaceReaction = typeof data.replaceReaction === 'string' ? data.replaceReaction.trim() : ''
          if (reqReaction && ALLOWED_REACTIONS.has(reqReaction)) {
            await addAppReaction({
              appId: config.appId,
              privateKeyPem: config.privateKeyPem,
              installationId,
              repo,
              number: num,
              commentId: typeof data.commentId === 'number' ? data.commentId : null,
              content: reqReaction,
              apiBase: config.githubApiBase,
            })
            if (replaceReaction && replaceReaction !== reqReaction && ALLOWED_REACTIONS.has(replaceReaction)) {
              await removeAppReaction({
                appId: config.appId,
                privateKeyPem: config.privateKeyPem,
                installationId,
                repo,
                number: num,
                commentId: typeof data.commentId === 'number' ? data.commentId : null,
                content: replaceReaction,
                appSlug: config.appSlug,
                apiBase: config.githubApiBase,
              }).catch(() => {})
            }
          } else if (typeof data.body === 'string' && data.body.trim()) {
            await postAppComment({
              appId: config.appId,
              privateKeyPem: config.privateKeyPem,
              installationId,
              repo,
              number: num,
              body: data.body.trim(),
              apiBase: config.githubApiBase,
            })
          }
          ws.send(JSON.stringify({ type: 'reply_result', deliveryId, ok: true }))
        } catch (err) {
          ws.send(JSON.stringify({ type: 'reply_result', deliveryId, ok: false, error: err instanceof Error ? err.message : String(err) }))
        }
        return
      }
      if (data?.type === 'issue_ops') {
        const deliveryId = typeof data.deliveryId === 'string' ? data.deliveryId : ''
        const repo = normalizeRepo(typeof data.repo === 'string' ? data.repo : '')
        const num = Number(data.number ?? 0)
        const installationId = Number(data.installationId ?? 0)
        const ops = data.ops && typeof data.ops === 'object' ? data.ops : {}
        if (!repo || !Number.isFinite(num) || num <= 0 || !installationId) {
          ws.send(JSON.stringify({ type: 'issue_ops_result', deliveryId, ok: false, error: 'Invalid issue_ops target or installationId' }))
          return
        }
        if (!identity.isOperator && !identity.allowedRepos.has(repo.toLowerCase())) {
          ws.send(JSON.stringify({ type: 'issue_ops_result', deliveryId, ok: false, error: 'Forbidden: repository not accessible to this session' }))
          return
        }
        if (!config.appId || !config.privateKeyPem) {
          ws.send(JSON.stringify({ type: 'issue_ops_result', deliveryId, ok: false, error: 'GitHub App credentials not configured on server' }))
          return
        }
        const common = {
          appId: config.appId,
          privateKeyPem: config.privateKeyPem,
          installationId,
          repo,
          number: num,
          apiBase: config.githubApiBase,
        }
        const applied = {
          addAssignees: /** @type {string[]} */ ([]),
          removeAssignees: /** @type {string[]} */ ([]),
          addReviewers: /** @type {string[]} */ ([]),
          removeReviewers: /** @type {string[]} */ ([]),
          addLabels: /** @type {string[]} */ ([]),
          removeLabels: /** @type {string[]} */ ([]),
        }
        /** @type {string[]} */
        const errors = []
        if (Array.isArray(ops.addAssignees) && ops.addAssignees.length > 0) {
          try {
            applied.addAssignees = await addAppAssignees({ ...common, assignees: ops.addAssignees })
          } catch (err) {
            errors.push(err instanceof Error ? err.message : String(err))
          }
        }
        if (Array.isArray(ops.removeAssignees) && ops.removeAssignees.length > 0) {
          try {
            applied.removeAssignees = await removeAppAssignees({ ...common, assignees: ops.removeAssignees })
          } catch (err) {
            errors.push(err instanceof Error ? err.message : String(err))
          }
        }
        if (Array.isArray(ops.addReviewers) && ops.addReviewers.length > 0) {
          try {
            applied.addReviewers = await addAppReviewers({ ...common, reviewers: ops.addReviewers })
          } catch (err) {
            errors.push(err instanceof Error ? err.message : String(err))
          }
        }
        if (Array.isArray(ops.removeReviewers) && ops.removeReviewers.length > 0) {
          try {
            applied.removeReviewers = await removeAppReviewers({ ...common, reviewers: ops.removeReviewers })
          } catch (err) {
            errors.push(err instanceof Error ? err.message : String(err))
          }
        }
        if (Array.isArray(ops.addLabels) && ops.addLabels.length > 0) {
          try {
            applied.addLabels = await addAppLabels({ ...common, labels: ops.addLabels })
          } catch (err) {
            errors.push(err instanceof Error ? err.message : String(err))
          }
        }
        if (Array.isArray(ops.removeLabels) && ops.removeLabels.length > 0) {
          try {
            applied.removeLabels = await removeAppLabels({ ...common, labels: ops.removeLabels })
          } catch (err) {
            errors.push(err instanceof Error ? err.message : String(err))
          }
        }
        ws.send(
          JSON.stringify({
            type: 'issue_ops_result',
            deliveryId,
            ok: errors.length === 0,
            repo,
            number: num,
            installationId,
            applied,
            errors,
          }),
        )
      }
    })

    ws.on('close', () => hub.unregister(ws))
    ws.on('error', () => hub.unregister(ws))
  })

  const server = http.createServer(async (req, res) => {
    try {
      const origin = resolveOrigin(req, config)
      const url = new URL(req.url || '/', origin)
      const method = (req.method || 'GET').toUpperCase()

      if ((url.pathname === '/' || url.pathname === '/index.html') && (method === 'GET' || method === 'HEAD')) {
        const html = renderLandingPageHtml({
          origin,
          appConfigured: isAppConfigured(config),
          oauthConfigured: isOAuthConfigured(config),
          appSlug: config.appSlug || null,
          version: RELAY_VERSION,
        })
        res.writeHead(200, {
          'content-type': 'text/html; charset=utf-8',
          'cache-control': 'no-store',
          'x-content-type-options': 'nosniff',
        })
        res.end(method === 'HEAD' ? undefined : html)
        return
      }

      if (url.pathname === '/health' && (method === 'GET' || method === 'HEAD')) {
        const payload = {
          ok: true,
          version: RELAY_VERSION,
          runtime: 'node-sealos',
          appConfigured: isAppConfigured(config),
          oauthConfigured: isOAuthConfigured(config),
          appSlug: config.appSlug || null,
        }
        if (method === 'HEAD') {
          res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
          res.end()
          return
        }
        sendJson(res, 200, payload)
        return
      }

      // =========================================================================
      // GitHub OAuth login (Orca-style: zero manual URL/Token entry in Kettu)
      // =========================================================================
      if (url.pathname === '/v1/auth/start' && method === 'POST') {
        if (!isOAuthConfigured(config)) {
          sendJson(res, 503, {
            error: 'GitHub OAuth login is not configured (requires GITHUB_APP_CLIENT_ID and GITHUB_APP_CLIENT_SECRET).',
          })
          return
        }
        const state = randomToken(24)
        const sessionCode = randomToken(32)
        store.createOAuthSession({ state, sessionCodeHash: sha256Hex(sessionCode) })
        const redirectUri = `${origin}/auth/callback`
        const authorizeUrl = `${config.githubOAuthBase}/login/oauth/authorize?client_id=${encodeURIComponent(config.clientId)}&redirect_uri=${encodeURIComponent(redirectUri)}&state=${encodeURIComponent(state)}`
        sendJson(res, 200, {
          authorizeUrl,
          state,
          sessionCode,
          expiresInSec: 600,
        })
        return
      }

      if (url.pathname === '/auth/callback' && method === 'GET') {
        if (!isOAuthConfigured(config)) {
          sendHtml(
            res,
            503,
            renderOAuthResultHtml({ ok: false, title: '未启用 OAuth 登录', detail: '请先在 Sealos 配置 GITHUB_APP_CLIENT_ID 与 GITHUB_APP_CLIENT_SECRET。' }),
            { 'cache-control': 'no-store' },
          )
          return
        }
        const code = String(url.searchParams.get('code') || '').trim()
        const state = String(url.searchParams.get('state') || '').trim()
        if (!code || !state) {
          sendHtml(
            res,
            400,
            renderOAuthResultHtml({ ok: false, title: '参数缺失', detail: '缺少 code 或 state，请回到 Kettu 重新发起登录。' }),
            { 'cache-control': 'no-store' },
          )
          return
        }
        const session = store.getOAuthSession(state)
        if (!session || String(session.status) !== 'pending') {
          sendHtml(
            res,
            400,
            renderOAuthResultHtml({ ok: false, title: '登录会话已失效', detail: '请回到 Kettu 重新点击「用 GitHub 登录」。' }),
            { 'cache-control': 'no-store' },
          )
          return
        }
        try {
          const accessToken = await exchangeOAuthCode({
            clientId: config.clientId,
            clientSecret: config.clientSecret,
            code,
            redirectUri: `${origin}/auth/callback`,
            oauthBase: config.githubOAuthBase,
          })
          const user = await fetchGitHubUser({ accessToken, apiBase: config.githubApiBase })
          const access = await listUserAccessibleRepos({ accessToken, apiBase: config.githubApiBase })
          const sessionToken = `kgr_${randomToken(32)}`
          store.createAuthToken({
            tokenHash: sha256Hex(sessionToken),
            githubId: user.id,
            githubLogin: user.login,
            allowedInstallations: access.installationIds,
            allowedRepos: access.repos,
          })
          store.completeOAuthSession({
            state,
            status: 'ok',
            pickupToken: sessionToken,
            githubId: user.id,
            githubLogin: user.login,
          })
          sendHtml(
            res,
            200,
            renderOAuthResultHtml({
              ok: true,
              title: `登录成功：@${user.login}`,
              detail: `已同步你有权限访问的 ${access.repos.length} 个仓库。可以关闭此页面返回 Kettu。`,
            }),
            { 'cache-control': 'no-store' },
          )
        } catch (err) {
          sendHtml(
            res,
            502,
            renderOAuthResultHtml({ ok: false, title: '登录失败', detail: err instanceof Error ? err.message : String(err) }),
            { 'cache-control': 'no-store' },
          )
        }
        return
      }

      if (url.pathname === '/v1/auth/poll' && method === 'POST') {
        const rawBuf = await readRawBody(req)
        const body = JSON.parse(rawBuf.toString('utf8'))
        const state = String(body.state || '').trim()
        const sessionCode = String(body.sessionCode || '').trim()
        if (!state || !sessionCode) {
          sendJson(res, 400, { status: 'invalid' })
          return
        }
        const session = store.getOAuthSession(state)
        if (!session) {
          sendJson(res, 200, { status: 'expired' })
          return
        }
        if (!timingSafeEqualString(sha256Hex(sessionCode), String(session.session_code_hash))) {
          sendJson(res, 401, { status: 'unauthorized' })
          return
        }
        const status = String(session.status)
        if (status === 'pending') {
          sendJson(res, 200, { status: 'pending' })
          return
        }
        if (status === 'denied') {
          sendJson(res, 200, { status: 'denied', login: session.github_login ?? null })
          return
        }
        if (status === 'ok' && session.pickup_token) {
          const token = String(session.pickup_token)
          store.clearOAuthPickup(state)
          sendJson(res, 200, {
            status: 'ok',
            token,
            githubId: String(session.github_id ?? ''),
            login: String(session.github_login ?? ''),
          })
          return
        }
        sendJson(res, 200, { status: 'expired' })
        return
      }

      if (url.pathname === '/v1/auth/logout' && method === 'POST') {
        const raw = extractBearer(req.headers.authorization)
        if (raw && raw.startsWith('kgr_')) {
          store.revokeAuthTokenHash(sha256Hex(raw))
        }
        sendJson(res, 200, { ok: true })
        return
      }

      if (url.pathname === '/setup' || url.pathname === '/setup/callback') {
        if (!config.relayAuthToken) {
          res
            .writeHead(503, { 'cache-control': 'no-store' })
            .end('RELAY_AUTH_TOKEN must be configured before accessing /setup.')
          return
        }
        if (!verifySetupAuth(req.headers.authorization, config.relayAuthToken)) {
          res
            .writeHead(401, {
              'www-authenticate': 'Basic realm="Kettu GitHub Relay Setup", charset="UTF-8"',
              'cache-control': 'no-store',
            })
            .end('Authentication required. Enter any username (e.g. admin) and RELAY_AUTH_TOKEN as password.')
          return
        }
      }

      if (url.pathname === '/setup' && method === 'GET') {
        sendHtml(res, 200, renderManifestSetupHtml(origin), { 'cache-control': 'no-store' })
        return
      }

      if (url.pathname === '/setup/callback' && method === 'GET') {
        const code = url.searchParams.get('code')
        if (!code) {
          res.writeHead(400, { 'cache-control': 'no-store' }).end('Missing manifest code parameter.')
          return
        }
        try {
          const appData = await exchangeManifestCode(code, config.githubApiBase)
          sendHtml(res, 200, renderManifestCallbackHtml(appData), { 'cache-control': 'no-store' })
        } catch (err) {
          res.writeHead(502, { 'cache-control': 'no-store' }).end(err instanceof Error ? err.message : 'Manifest conversion failed')
        }
        return
      }

      if (url.pathname === '/webhook' && method === 'POST') {
        if (!config.webhookSecret) {
          res.writeHead(503).end('GITHUB_WEBHOOK_SECRET not configured')
          return
        }
        const rawBuf = await readRawBody(req)
        const signature = req.headers['x-hub-signature-256']
        if (!verifyGitHubSignature(rawBuf, Array.isArray(signature) ? signature[0] : signature, config.webhookSecret)) {
          res.writeHead(401).end('Invalid webhook signature')
          return
        }
        const event = String(req.headers['x-github-event'] || '').trim().toLowerCase()
        const deliveryId = String(req.headers['x-github-delivery'] || '').trim()
        if (!event || !deliveryId) {
          res.writeHead(400).end('Missing GitHub event headers')
          return
        }
        if (event === 'ping') {
          sendJson(res, 202, { ok: true, pong: true })
          return
        }
        let payload
        try {
          payload = JSON.parse(rawBuf.toString('utf8'))
        } catch {
          res.writeHead(400).end('Invalid JSON payload')
          return
        }
        const envelope = compactWebhookEvent({
          deliveryId,
          event,
          payload,
          ownerGithubIds: config.ownerGithubIds,
          appSlug: config.appSlug,
        })
        if (!envelope) {
          sendJson(res, 202, { ok: true, ignored: true })
          return
        }
        const outcome = hub.dispatchDelivery(envelope)
        sendJson(res, 202, { ok: true, ...outcome })
        return
      }

      /** @type {ReturnType<typeof resolvePrincipal>} */
      let principal = null
      if (url.pathname.startsWith('/v1/')) {
        principal = resolvePrincipal(req.headers.authorization, config, store)
        if (!principal) {
          sendJson(res, 401, { error: 'Unauthorized' })
          return
        }
      }

      if (url.pathname === '/v1/state' && method === 'GET') {
        let installations = []
        if (config.appId && config.privateKeyPem) {
          try {
            const allInstalls = await listAppInstallations({
              appId: config.appId,
              privateKeyPem: config.privateKeyPem,
              apiBase: config.githubApiBase,
            })
            installations = filterInstallationsForPrincipal(allInstalls, principal)
          } catch {
            installations = []
          }
        }
        sendJson(res, 200, {
          version: RELAY_VERSION,
          runtime: 'node-sealos',
          appConfigured: isAppConfigured(config),
          appSlug: config.appSlug || null,
          setupUrl: `${origin}/setup`,
          installUrl: buildInstallUrl(config),
          installations,
          ...hub.getState(principal ?? undefined),
        })
        return
      }

      if (url.pathname === '/v1/installations' && method === 'GET') {
        if (!config.appId || !config.privateKeyPem) {
          sendJson(res, 200, { installations: [], appConfigured: false })
          return
        }
        const allInstalls = await listAppInstallations({
          appId: config.appId,
          privateKeyPem: config.privateKeyPem,
          apiBase: config.githubApiBase,
        })
        sendJson(res, 200, { installations: filterInstallationsForPrincipal(allInstalls, principal), appConfigured: true })
        return
      }

      if (url.pathname === '/v1/test-reply' && method === 'POST') {
        if (!config.appId || !config.privateKeyPem) {
          sendJson(res, 400, { ok: false, error: 'GitHub App credentials not configured on server' })
          return
        }
        const rawBuf = await readRawBody(req)
        const body = JSON.parse(rawBuf.toString('utf8'))
        const repo = normalizeRepo(String(body.repo ?? ''))
        const num = Number(body.number ?? 0)
        const installationId = Number(body.installationId ?? 0)
        if (!repo || !Number.isFinite(num) || num <= 0 || !installationId) {
          sendJson(res, 400, { ok: false, error: 'Provide valid repo, number and installationId' })
          return
        }
        if (principal && !principal.isOperator && !principal.allowedRepos.has(repo.toLowerCase())) {
          sendJson(res, 403, { ok: false, error: 'Forbidden: repository not accessible to this session' })
          return
        }
        if (body.dryRun !== false) {
          sendJson(res, 200, { ok: true, dryRun: true, repo, number: num })
          return
        }
        await postAppComment({
          appId: config.appId,
          privateKeyPem: config.privateKeyPem,
          installationId,
          repo,
          number: num,
          body: String(body.text ?? 'Kettu GitHub Relay test comment (bot identity verified).').slice(0, 4_000),
          apiBase: config.githubApiBase,
        })
        sendJson(res, 200, { ok: true, dryRun: false })
        return
      }

      res.writeHead(404).end('Not Found')
    } catch (err) {
      console.error('Request error:', err instanceof Error ? err.message : String(err))
      if (!res.headersSent) {
        sendJson(res, 500, { error: 'Internal server error' })
      }
    }
  })

  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url || '/', 'http://localhost')
    if (url.pathname !== '/v1/host') {
      socket.write('HTTP/1.1 404 Not Found\r\n\r\n')
      socket.destroy()
      return
    }
    const principal = resolvePrincipal(req.headers.authorization, config, store)
    if (!principal) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n')
      socket.destroy()
      return
    }
    const hostId = url.searchParams.get('hostId') || 'kettu-host'
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req, { ...principal, hostId })
    })
  })

  return {
    server,
    wss,
    store,
    hub,
    config,
    close: () =>
      new Promise((resolve) => {
        wss.close(() => {
          server.close(() => {
            store.close()
            resolve(undefined)
          })
        })
      }),
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  const app = createRelayServer()
  app.server.listen(app.config.port, app.config.host, () => {
    console.log(`kettu-github-relay server v${RELAY_VERSION} listening on http://${app.config.host}:${app.config.port}`)
  })
  const shutdown = () => {
    void app.close().then(() => process.exit(0))
  }
  process.on('SIGTERM', shutdown)
  process.on('SIGINT', shutdown)
}
