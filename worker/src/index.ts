import { verifyBearerToken, verifyGitHubSignature } from './crypto.ts'
import {
  exchangeManifestCode,
  listAppInstallations,
  postAppComment,
  renderManifestCallbackHtml,
  renderManifestSetupHtml,
} from './github.ts'
import { RelayHub, type Env } from './hub.ts'
import { compactWebhookEvent, normalizeRepo, RELAY_VERSION } from './protocol.ts'

export { RelayHub }

function getHubStub(env: Env): DurableObjectStub<RelayHub> {
  return env.RELAY_HUB.get(env.RELAY_HUB.idFromName('default'))
}

function parseOwnerIds(raw: string | undefined): Set<string> {
  return new Set(
    String(raw ?? '')
      .split(/[,\s]+/)
      .map((s) => s.trim())
      .filter((s) => /^\d+$/.test(s)),
  )
}

function isAppConfigured(env: Env): boolean {
  return Boolean(env.GITHUB_APP_ID && env.GITHUB_APP_PRIVATE_KEY && env.GITHUB_WEBHOOK_SECRET)
}

function buildInstallUrl(env: Env): string | null {
  const slug = (env.APP_SLUG ?? '').trim()
  return slug ? `https://github.com/apps/${encodeURIComponent(slug)}/installations/new` : null
}

export async function handleRequest(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url)

  if (url.pathname === '/health' && request.method === 'GET') {
    return Response.json({
      ok: true,
      version: RELAY_VERSION,
      appConfigured: isAppConfigured(env),
      appSlug: (env.APP_SLUG ?? '').trim() || null,
    })
  }

  if (url.pathname === '/setup' && request.method === 'GET') {
    return new Response(renderManifestSetupHtml(url.origin), {
      headers: { 'content-type': 'text/html; charset=utf-8' },
    })
  }

  if (url.pathname === '/setup/callback' && request.method === 'GET') {
    const code = url.searchParams.get('code')
    if (!code) {
      return new Response('Missing manifest code parameter.', { status: 400 })
    }
    try {
      const appData = await exchangeManifestCode(code)
      return new Response(renderManifestCallbackHtml(appData), {
        headers: {
          'content-type': 'text/html; charset=utf-8',
          'cache-control': 'no-store',
        },
      })
    } catch (err) {
      return new Response(err instanceof Error ? err.message : 'Manifest conversion failed', { status: 502 })
    }
  }

  if (url.pathname === '/webhook' && request.method === 'POST') {
    if (!env.GITHUB_WEBHOOK_SECRET) {
      return new Response('GITHUB_WEBHOOK_SECRET not configured', { status: 503 })
    }
    const rawBody = await request.text()
    const signature = request.headers.get('x-hub-signature-256')
    const valid = await verifyGitHubSignature(rawBody, signature, env.GITHUB_WEBHOOK_SECRET)
    if (!valid) {
      return new Response('Invalid webhook signature', { status: 401 })
    }

    const event = (request.headers.get('x-github-event') ?? '').trim().toLowerCase()
    const deliveryId = (request.headers.get('x-github-delivery') ?? '').trim()
    if (!event || !deliveryId) {
      return new Response('Missing GitHub event headers', { status: 400 })
    }
    if (event === 'ping') {
      return Response.json({ ok: true, pong: true }, { status: 202 })
    }

    let payload: Record<string, any>
    try {
      payload = JSON.parse(rawBody)
    } catch {
      return new Response('Invalid JSON payload', { status: 400 })
    }

    const envelope = compactWebhookEvent({
      deliveryId,
      event,
      payload,
      ownerGithubIds: parseOwnerIds(env.OWNER_GITHUB_IDS),
      appSlug: env.APP_SLUG,
    })
    if (!envelope) {
      return Response.json({ ok: true, ignored: true }, { status: 202 })
    }

    const hub = getHubStub(env)
    const dispatchRes = await hub.fetch('https://hub/dispatch', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(envelope),
    })
    const outcome = await dispatchRes.json()
    return Response.json({ ok: true, ...(outcome as Record<string, unknown>) }, { status: 202 })
  }

  // Protected /v1/* endpoints require Bearer RELAY_AUTH_TOKEN.
  if (url.pathname.startsWith('/v1/')) {
    if (!verifyBearerToken(request.headers.get('authorization'), env.RELAY_AUTH_TOKEN)) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 })
    }
  }

  if (url.pathname === '/v1/host') {
    if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('Expected WebSocket upgrade', { status: 426 })
    }
    const hostId = url.searchParams.get('hostId') ?? 'kettu-host'
    const hub = getHubStub(env)
    return hub.fetch(`https://hub/ws?hostId=${encodeURIComponent(hostId)}`, {
      headers: request.headers,
    })
  }

  if (url.pathname === '/v1/state' && request.method === 'GET') {
    const hub = getHubStub(env)
    const hubStateRes = await hub.fetch('https://hub/state')
    const hubState = (await hubStateRes.json()) as {
      onlineHostIds: string[]
      pendingDeliveries: number
      recentEvents: unknown[]
    }
    let installations: unknown[] = []
    if (env.GITHUB_APP_ID && env.GITHUB_APP_PRIVATE_KEY) {
      try {
        installations = await listAppInstallations(env.GITHUB_APP_ID, env.GITHUB_APP_PRIVATE_KEY)
      } catch {
        installations = []
      }
    }
    return Response.json({
      version: RELAY_VERSION,
      appConfigured: isAppConfigured(env),
      appSlug: (env.APP_SLUG ?? '').trim() || null,
      setupUrl: `${url.origin}/setup`,
      installUrl: buildInstallUrl(env),
      installations,
      ...hubState,
    })
  }

  if (url.pathname === '/v1/installations' && request.method === 'GET') {
    if (!env.GITHUB_APP_ID || !env.GITHUB_APP_PRIVATE_KEY) {
      return Response.json({ installations: [], appConfigured: false })
    }
    const installations = await listAppInstallations(env.GITHUB_APP_ID, env.GITHUB_APP_PRIVATE_KEY)
    return Response.json({ installations, appConfigured: true })
  }

  if (url.pathname === '/v1/test-reply' && request.method === 'POST') {
    if (!env.GITHUB_APP_ID || !env.GITHUB_APP_PRIVATE_KEY) {
      return Response.json({ ok: false, error: 'GitHub App credentials not configured on Worker' }, { status: 400 })
    }
    const body = (await request.json()) as {
      repo?: string
      number?: number
      installationId?: number
      dryRun?: boolean
      text?: string
    }
    const repo = normalizeRepo(String(body.repo ?? ''))
    const num = Number(body.number ?? 0)
    const installationId = Number(body.installationId ?? 0)
    if (!repo || !Number.isFinite(num) || num <= 0 || !installationId) {
      return Response.json({ ok: false, error: 'Provide valid repo, number and installationId' }, { status: 400 })
    }
    if (body.dryRun !== false) {
      return Response.json({ ok: true, dryRun: true, repo, number: num })
    }
    await postAppComment({
      appId: env.GITHUB_APP_ID,
      privateKeyPem: env.GITHUB_APP_PRIVATE_KEY,
      installationId,
      repo,
      number: num,
      body: String(body.text ?? 'Kettu GitHub Relay test comment (bot identity verified).').slice(0, 4_000),
    })
    return Response.json({ ok: true, dryRun: false })
  }

  return new Response('Not Found', { status: 404 })
}

export default {
  fetch: handleRequest,
}
