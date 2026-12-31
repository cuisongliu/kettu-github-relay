import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { WebSocketServer } from 'ws'
import { verifyBearerToken, verifyGitHubSignature, verifySetupAuth } from './crypto.mjs'
import {
  addAppEyesReaction,
  exchangeManifestCode,
  listAppInstallations,
  postAppComment,
  renderManifestCallbackHtml,
  renderManifestSetupHtml,
} from './github.mjs'
import { compactWebhookEvent, normalizeRepo, RELAY_VERSION } from './protocol.mjs'
import { RelayHub, RelayStore } from './store.mjs'

const MAX_HTTP_BODY_BYTES = 2 * 1024 * 1024
const MAX_WS_PAYLOAD_BYTES = 256 * 1024

function readConfig(env = process.env) {
  return {
    port: Number(env.PORT || 8080),
    host: env.HOST || '0.0.0.0',
    dataDir: env.DATA_DIR || '/data',
    publicOrigin: String(env.PUBLIC_URL || '').trim().replace(/\/+$/, ''),
    relayAuthToken: String(env.RELAY_AUTH_TOKEN || '').trim(),
    appId: String(env.GITHUB_APP_ID || '').trim(),
    privateKeyPem: String(env.GITHUB_APP_PRIVATE_KEY || ''),
    webhookSecret: String(env.GITHUB_WEBHOOK_SECRET || '').trim(),
    appSlug: String(env.APP_SLUG || '').trim(),
    githubApiBase: String(env.GITHUB_API_BASE || 'https://api.github.com').trim().replace(/\/+$/, ''),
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

  wss.on('connection', (ws, _req, hostId) => {
    hub.register(ws, hostId)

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
        if (!config.appId || !config.privateKeyPem) {
          ws.send(JSON.stringify({ type: 'reply_result', deliveryId, ok: false, error: 'GitHub App credentials not configured on server' }))
          return
        }
        try {
          if (data.reaction === 'eyes') {
            await addAppEyesReaction({
              appId: config.appId,
              privateKeyPem: config.privateKeyPem,
              installationId,
              repo,
              number: num,
              commentId: typeof data.commentId === 'number' ? data.commentId : null,
              apiBase: config.githubApiBase,
            })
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

      if (url.pathname === '/health' && method === 'GET') {
        sendJson(res, 200, {
          ok: true,
          version: RELAY_VERSION,
          runtime: 'node-sealos',
          appConfigured: isAppConfigured(config),
          appSlug: config.appSlug || null,
        })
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

      if (url.pathname.startsWith('/v1/')) {
        if (!verifyBearerToken(req.headers.authorization, config.relayAuthToken)) {
          sendJson(res, 401, { error: 'Unauthorized' })
          return
        }
      }

      if (url.pathname === '/v1/state' && method === 'GET') {
        let installations = []
        if (config.appId && config.privateKeyPem) {
          try {
            installations = await listAppInstallations({
              appId: config.appId,
              privateKeyPem: config.privateKeyPem,
              apiBase: config.githubApiBase,
            })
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
          ...hub.getState(),
        })
        return
      }

      if (url.pathname === '/v1/installations' && method === 'GET') {
        if (!config.appId || !config.privateKeyPem) {
          sendJson(res, 200, { installations: [], appConfigured: false })
          return
        }
        const installations = await listAppInstallations({
          appId: config.appId,
          privateKeyPem: config.privateKeyPem,
          apiBase: config.githubApiBase,
        })
        sendJson(res, 200, { installations, appConfigured: true })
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
    if (!verifyBearerToken(req.headers.authorization, config.relayAuthToken)) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n')
      socket.destroy()
      return
    }
    const hostId = url.searchParams.get('hostId') || 'kettu-host'
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req, hostId)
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
