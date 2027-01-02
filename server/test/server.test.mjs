import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import WebSocket from 'ws'
import {
  createGitHubAppJwt,
  timingSafeEqualString,
  verifyBearerToken,
  verifyGitHubSignature,
  verifySetupAuth,
} from '../src/crypto.mjs'
import { renderLandingPageHtml } from '../src/landing.mjs'
import {
  ALLOWED_REACTIONS,
  addAppAssignees,
  addAppLabels,
  addAppReviewers,
  removeAppAssignees,
  removeAppLabels,
  removeAppReaction,
  removeAppReviewers,
  renderManifestCallbackHtml,
  renderManifestSetupHtml,
  sanitizeAssignees,
  sanitizeLabels,
} from '../src/github.mjs'
import { createRelayServer, resolvePrivateKeyPem } from '../src/index.mjs'
import { RelayStore } from '../src/store.mjs'
import {
  botMatchesDelivery,
  compactWebhookEvent,
  extractMentionHandle,
  MAX_DELIVERY_BYTES,
} from '../src/protocol.mjs'

function signWebhook(body, secret) {
  return `sha256=${crypto.createHmac('sha256', secret).update(body).digest('hex')}`
}

test('timingSafeEqualString, verifyBearerToken, and verifyGitHubSignature', () => {
  assert.equal(timingSafeEqualString('abc', 'abc'), true)
  assert.equal(timingSafeEqualString('abc', 'abd'), false)
  assert.equal(verifyBearerToken('Bearer tok_1', 'tok_1'), true)
  assert.equal(verifyBearerToken('Bearer wrong', 'tok_1'), false)

  const body = JSON.stringify({ action: 'opened' })
  const sig = signWebhook(body, 'whsec_test')
  assert.equal(verifyGitHubSignature(body, sig, 'whsec_test'), true)
  assert.equal(verifyGitHubSignature(body + 'x', sig, 'whsec_test'), false)
  assert.equal(verifyGitHubSignature(body, null, 'whsec_test'), false)
})

test('createGitHubAppJwt accepts BOTH PKCS#1 and PKCS#8 RSA keys natively', () => {
  const kp = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 })
  const pkcs1 = kp.privateKey.export({ type: 'pkcs1', format: 'pem' })
  const pkcs8 = kp.privateKey.export({ type: 'pkcs8', format: 'pem' })
  const pubPem = kp.publicKey.export({ type: 'spki', format: 'pem' })

  for (const pem of [pkcs1, pkcs8]) {
    const jwt = createGitHubAppJwt('98765', pem, 1_700_000_000)
    const [h, p, s] = jwt.split('.')
    const header = JSON.parse(Buffer.from(h, 'base64url').toString('utf8'))
    const claims = JSON.parse(Buffer.from(p, 'base64url').toString('utf8'))
    assert.equal(header.alg, 'RS256')
    assert.equal(claims.iss, '98765')
    const ok = crypto.verify('RSA-SHA256', Buffer.from(`${h}.${p}`), pubPem, Buffer.from(s, 'base64url'))
    assert.equal(ok, true)
  }
})

test('compactWebhookEvent trims oversized unicode payload <= 16 KB and maps roles', () => {
  const env = compactWebhookEvent({
    deliveryId: 'd-huge',
    event: 'issue_comment',
    payload: {
      action: 'created',
      installation: { id: 12 },
      repository: { full_name: 'cuisongliu/kettu-github-relay' },
      issue: { number: 3, title: 'Big issue', state: 'open' },
      comment: {
        id: 88,
        body: `/dev ${'中文测试🚀'.repeat(4000)}`,
        author_association: 'MEMBER',
        user: { id: 22, login: 'teammate', type: 'User' },
      },
    },
    ownerGithubIds: new Set(['1']),
  })
  assert.ok(env)
  assert.equal(env.authorRole, 'maintainer')
  assert.equal(env.mentionHandle, 'dev')
  assert.ok(Buffer.byteLength(JSON.stringify(env), 'utf8') <= MAX_DELIVERY_BYTES)
  assert.equal(extractMentionHandle('```\n/skip\n``` `/skip2`'), null)
  assert.equal(extractMentionHandle('@octocat please take a look'), null)
  assert.equal(extractMentionHandle('see https://example.com/bug for details'), null)
  assert.equal(extractMentionHandle('/kettu bug please check'), 'bug')
  assert.equal(extractMentionHandle('!fix typo'), 'fix')
  assert.equal(extractMentionHandle('/bugfix later'), 'bugfix')
  assert.equal(botMatchesDelivery({ repos: ['cuisongliu/kettu-github-relay'], events: ['issue_comment'] }, env), true)

  const labeledEnv = compactWebhookEvent({
    deliveryId: 'd-labeled',
    event: 'issues',
    payload: {
      action: 'labeled',
      installation: { id: 12 },
      repository: { full_name: 'sealos-apps/manta' },
      issue: { number: 125, title: 'Bug', state: 'open', labels: [{ name: 'bug' }, { name: 'ui' }] },
      label: { name: 'ui' },
      sender: { id: 1, login: 'cuisongliu', type: 'User' },
    },
    ownerGithubIds: new Set(['1']),
  })
  assert.equal(labeledEnv.addedLabel, 'ui')
  assert.deepEqual(labeledEnv.labels, ['bug', 'ui'])

  const openedEnv = compactWebhookEvent({
    deliveryId: 'd-opened',
    event: 'issues',
    payload: {
      action: 'opened',
      installation: { id: 12 },
      repository: { full_name: 'sealos-apps/manta' },
      issue: { number: 125, title: 'Bug', state: 'open', labels: [{ name: 'bug' }] },
      sender: { id: 1, login: 'cuisongliu', type: 'User' },
    },
    ownerGithubIds: new Set(['1']),
  })
  assert.equal(openedEnv.addedLabel, undefined)

  const unlabeledEnv = compactWebhookEvent({
    deliveryId: 'd-unlabeled',
    event: 'issues',
    payload: {
      action: 'unlabeled',
      installation: { id: 12 },
      repository: { full_name: 'sealos-apps/manta' },
      issue: { number: 125, title: 'Bug', state: 'open', labels: [] },
      label: { name: 'triage' },
      sender: { id: 1, login: 'cuisongliu', type: 'User' },
    },
    ownerGithubIds: new Set(['1']),
  })
  assert.equal(unlabeledEnv.removedLabel, 'triage')

  const assignedEnv = compactWebhookEvent({
    deliveryId: 'd-assigned',
    event: 'issues',
    payload: {
      action: 'assigned',
      installation: { id: 12 },
      repository: { full_name: 'sealos-apps/manta' },
      issue: { number: 125, title: 'Bug', state: 'open', labels: [] },
      assignee: { login: 'alice', id: 99 },
      sender: { id: 1, login: 'cuisongliu', type: 'User' },
    },
    ownerGithubIds: new Set(['1']),
  })
  assert.equal(assignedEnv.assignee, 'alice')
})

test('manifest HTML escapes values, supports org creation and public default, and highlights Sealos env vars', () => {
  const setup = renderManifestSetupHtml('https://relay.sealos.run')
  assert.ok(setup.includes('https://relay.sealos.run/webhook'))
  assert.ok(setup.includes('&quot;public&quot;:true'))
  assert.ok(setup.includes('https://github.com/organizations/'))
  const cb = renderManifestCallbackHtml({ id: 5, slug: 'a<b>', webhook_secret: 's<1>', pem: '---KEY---' })
  assert.ok(cb.includes('a&lt;b&gt;'))
  assert.ok(!cb.includes('a<b>'))
  assert.ok(cb.includes('Sealos App Launchpad'))
})

test('end-to-end HTTP + SQLite queue + WebSocket replay and dedup', async () => {
  const app = createRelayServer({
    dbPath: ':memory:',
    env: {
      RELAY_AUTH_TOKEN: 'secret_relay_tok',
      GITHUB_WEBHOOK_SECRET: 'secret_wh',
      APP_SLUG: 'sealos-relay',
      OWNER_GITHUB_IDS: '100',
    },
  })
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve))
  const { port } = app.server.address()
  const baseUrl = `http://127.0.0.1:${port}`

  try {
    // 1. /health
    const health = await (await fetch(`${baseUrl}/health`)).json()
    assert.equal(health.ok, true)
    assert.equal(health.runtime, 'node-sealos')

    // 2. /v1/state auth gate
    const unauth = await fetch(`${baseUrl}/v1/state`)
    assert.equal(unauth.status, 401)
    const state0 = await (await fetch(`${baseUrl}/v1/state`, { headers: { authorization: 'Bearer secret_relay_tok' } })).json()
    assert.equal(state0.pendingDeliveries, 0)

    // 3. /webhook rejects bad signature
    const webhookBody = JSON.stringify({
      action: 'opened',
      installation: { id: 55 },
      repository: { full_name: 'cuisongliu/kettu-github-relay', html_url: 'https://github.com/cuisongliu/kettu-github-relay' },
      issue: {
        number: 10,
        title: 'Offline event',
        state: 'open',
        body: 'Queued while Mac sleeps',
        html_url: 'https://github.com/cuisongliu/kettu-github-relay/issues/10',
        user: { id: 100, login: 'cuisongliu', type: 'User' },
      },
    })
    const badSigRes = await fetch(`${baseUrl}/webhook`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-github-event': 'issues',
        'x-github-delivery': 'deliv-offline-1',
        'x-hub-signature-256': 'sha256=' + '0'.repeat(64),
      },
      body: webhookBody,
    })
    assert.equal(badSigRes.status, 401)

    // 4. Valid webhook queues offline delivery
    const goodHeaders = {
      'content-type': 'application/json',
      'x-github-event': 'issues',
      'x-github-delivery': 'deliv-offline-1',
      'x-hub-signature-256': signWebhook(webhookBody, 'secret_wh'),
    }
    const okRes = await fetch(`${baseUrl}/webhook`, { method: 'POST', headers: goodHeaders, body: webhookBody })
    assert.equal(okRes.status, 202)
    assert.equal((await okRes.json()).status, 'queued')

    // 5. Duplicate delivery is deduped
    const dupRes = await fetch(`${baseUrl}/webhook`, { method: 'POST', headers: goodHeaders, body: webhookBody })
    assert.equal((await dupRes.json()).status, 'deduped')

    // 6. Connect WS client, send hello, receive queued delivery, and ack it
    const received = await new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/v1/host?hostId=mac-test`, {
        headers: { authorization: 'Bearer secret_relay_tok' },
      })
      ws.on('open', () => {
        ws.send(
          JSON.stringify({
            type: 'hello',
            hostId: 'mac-test',
            bots: [{ botId: 'b1', handle: 'dev', name: 'Dev', repos: ['cuisongliu/kettu-github-relay'], events: ['issues'] }],
          }),
        )
      })
      ws.on('message', (raw) => {
        const msg = JSON.parse(raw.toString('utf8'))
        if (msg.type === 'delivery') {
          ws.send(JSON.stringify({ type: 'ack', deliveryId: msg.deliveryId, status: 'accepted' }))
          setTimeout(() => {
            ws.close()
            resolve(msg)
          }, 50)
        }
      })
      ws.on('error', reject)
    })

    assert.equal(received.deliveryId, 'deliv-offline-1')
    assert.equal(received.authorRole, 'owner')
    assert.equal(received.number, 10)

    const stateAfter = await (await fetch(`${baseUrl}/v1/state`, { headers: { authorization: 'Bearer secret_relay_tok' } })).json()
    assert.equal(stateAfter.pendingDeliveries, 0)
    assert.equal(stateAfter.recentEvents[0].status, 'acked')
  } finally {
    await app.close()
  }
})

test('RelayStore creates and persists file-backed SQLite DB in target DATA_DIR', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kettu-relay-test-'))
  try {
    const dbPath = path.join(dir, 'nested', 'relay.db')
    const store = new RelayStore(dbPath)
    store.markSeen('file-deliv-1')
    assert.equal(store.isSeen('file-deliv-1'), true)
    store.close()
    assert.equal(fs.existsSync(dbPath), true)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('/setup and /setup/callback enforce auth (Basic/Bearer) and fail closed without token', async () => {
  const basicOk = `Basic ${Buffer.from('admin:secret_setup_tok').toString('base64')}`
  const basicBad = `Basic ${Buffer.from('admin:wrong').toString('base64')}`
  assert.equal(verifySetupAuth(basicOk, 'secret_setup_tok'), true)
  assert.equal(verifySetupAuth('Bearer secret_setup_tok', 'secret_setup_tok'), true)
  assert.equal(verifySetupAuth(basicBad, 'secret_setup_tok'), false)
  assert.equal(verifySetupAuth(undefined, 'secret_setup_tok'), false)

  const appWithTok = createRelayServer({
    dbPath: ':memory:',
    env: { RELAY_AUTH_TOKEN: 'secret_setup_tok' },
  })
  await new Promise((resolve) => appWithTok.server.listen(0, '127.0.0.1', resolve))
  const baseWithTok = `http://127.0.0.1:${appWithTok.server.address().port}`
  try {
    const r1 = await fetch(`${baseWithTok}/setup`)
    assert.equal(r1.status, 401)
    assert.match(r1.headers.get('www-authenticate') ?? '', /Basic/i)

    const r2 = await fetch(`${baseWithTok}/setup/callback?code=abc`)
    assert.equal(r2.status, 401)

    const r3 = await fetch(`${baseWithTok}/setup`, { headers: { authorization: basicBad } })
    assert.equal(r3.status, 401)

    const r4 = await fetch(`${baseWithTok}/setup`, { headers: { authorization: basicOk } })
    assert.equal(r4.status, 200)
    assert.match(await r4.text(), /org-input/)

    const r5 = await fetch(`${baseWithTok}/setup`, { headers: { authorization: 'Bearer secret_setup_tok' } })
    assert.equal(r5.status, 200)
  } finally {
    await appWithTok.close()
  }

  const appNoTok = createRelayServer({ dbPath: ':memory:', env: {} })
  await new Promise((resolve) => appNoTok.server.listen(0, '127.0.0.1', resolve))
  const baseNoTok = `http://127.0.0.1:${appNoTok.server.address().port}`
  try {
    const r = await fetch(`${baseNoTok}/setup`)
    assert.equal(r.status, 503)
  } finally {
    await appNoTok.close()
  }
})

test('GitHub OAuth login enforces multi-tenant repo isolation, WS spoofing defense, one-time pickup, and revocation', async () => {
  const http = await import('node:http')
  let nextUser = { id: 999, login: 'stranger', token: 'gho_stranger' }
  const mockGh = http.createServer((req, res) => {
    if (req.url === '/login/oauth/access_token' && req.method === 'POST') {
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ access_token: nextUser.token }))
      return
    }
    if (req.url === '/user') {
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ id: nextUser.id, login: nextUser.login }))
      return
    }
    if (req.url?.startsWith('/user/installations') && !req.url.includes('/repositories')) {
      const auth = req.headers.authorization
      const installs = auth === 'Bearer gho_owner' ? [{ id: 199869985 }] : []
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ installations: installs }))
      return
    }
    if (req.url?.includes('/user/installations/199869985/repositories')) {
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ repositories: [{ full_name: 'sealos-apps/manta' }] }))
      return
    }
    res.writeHead(404).end()
  })
  await new Promise((resolve) => mockGh.listen(0, '127.0.0.1', resolve))
  const ghBase = `http://127.0.0.1:${mockGh.address().port}`

  const appUnconfigured = createRelayServer({ dbPath: ':memory:', env: { RELAY_AUTH_TOKEN: 'op' } })
  await new Promise((resolve) => appUnconfigured.server.listen(0, '127.0.0.1', resolve))
  const unconfBase = `http://127.0.0.1:${appUnconfigured.server.address().port}`
  try {
    const h = await (await fetch(`${unconfBase}/health`)).json()
    assert.equal(h.oauthConfigured, false)
    const s = await fetch(`${unconfBase}/v1/auth/start`, { method: 'POST' })
    assert.equal(s.status, 503)
  } finally {
    await appUnconfigured.close()
  }

  const kp = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 })
  const pkcs1 = kp.privateKey.export({ type: 'pkcs1', format: 'pem' })
  const app = createRelayServer({
    dbPath: ':memory:',
    env: {
      RELAY_AUTH_TOKEN: 'operator_tok',
      GITHUB_APP_ID: '12345',
      GITHUB_APP_PRIVATE_KEY: pkcs1,
      GITHUB_APP_CLIENT_ID: 'Iv1.test',
      GITHUB_APP_CLIENT_SECRET: 'sec_test',
      GITHUB_WEBHOOK_SECRET: 'whsec_mt',
      GITHUB_API_BASE: ghBase,
      GITHUB_OAUTH_BASE: ghBase,
    },
  })
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve))
  const port = app.server.address().port
  const base = `http://127.0.0.1:${port}`
  try {
    const h = await (await fetch(`${base}/health`)).json()
    assert.equal(h.oauthConfigured, true)

    // 1. Stranger signs in cleanly but gets 0 accessible repos
    const s1 = await (await fetch(`${base}/v1/auth/start`, { method: 'POST' })).json()
    const cb1 = await fetch(`${base}/auth/callback?code=c1&state=${encodeURIComponent(s1.state)}`)
    assert.equal(cb1.status, 200)
    const p1 = await (
      await fetch(`${base}/v1/auth/poll`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ state: s1.state, sessionCode: s1.sessionCode }),
      })
    ).json()
    assert.equal(p1.status, 'ok')
    const strangerTok = p1.token

    // Stranger cannot call /v1/test-reply for sealos-apps/manta
    const forbiddenReply = await fetch(`${base}/v1/test-reply`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${strangerTok}` },
      body: JSON.stringify({ repo: 'sealos-apps/manta', number: 1, installationId: 199869985, dryRun: true }),
    })
    assert.equal(forbiddenReply.status, 403)

    // 2. Owner signs in with access to sealos-apps/manta
    nextUser = { id: 4150905, login: 'cuisongliu', token: 'gho_owner' }
    const s2 = await (await fetch(`${base}/v1/auth/start`, { method: 'POST' })).json()
    const cb2 = await fetch(`${base}/auth/callback?code=c2&state=${encodeURIComponent(s2.state)}`)
    assert.equal(cb2.status, 200)

    const badPoll = await fetch(`${base}/v1/auth/poll`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ state: s2.state, sessionCode: 'wrong' }),
    })
    assert.equal(badPoll.status, 401)

    const okPoll = await (
      await fetch(`${base}/v1/auth/poll`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ state: s2.state, sessionCode: s2.sessionCode }),
      })
    ).json()
    assert.equal(okPoll.status, 'ok')
    const ownerTok = okPoll.token

    // Replay pickup blocked
    const replayPoll = await (
      await fetch(`${base}/v1/auth/poll`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ state: s2.state, sessionCode: s2.sessionCode }),
      })
    ).json()
    assert.equal(replayPoll.status, 'expired')

    // 3. Connect BOTH stranger (spoofing sealos-apps/manta!) and owner WS clients
    const strangerReceived = []
    const ownerReceived = []
    const wsStranger = new WebSocket(`ws://127.0.0.1:${port}/v1/host?hostId=stranger-pc`, {
      headers: { authorization: `Bearer ${strangerTok}` },
    })
    const wsOwner = new WebSocket(`ws://127.0.0.1:${port}/v1/host?hostId=owner-pc`, {
      headers: { authorization: `Bearer ${ownerTok}` },
    })
    await Promise.all([
      new Promise((r) => wsStranger.once('open', r)),
      new Promise((r) => wsOwner.once('open', r)),
    ])
    wsStranger.on('message', (d) => strangerReceived.push(JSON.parse(d.toString('utf8'))))
    wsOwner.on('message', (d) => ownerReceived.push(JSON.parse(d.toString('utf8'))))
    wsStranger.send(JSON.stringify({ type: 'hello', hostId: 'stranger-pc', bots: [{ botId: 'x', handle: 'x', name: 'X', repos: ['sealos-apps/manta'], events: ['issues'] }] }))
    wsOwner.send(JSON.stringify({ type: 'hello', hostId: 'owner-pc', bots: [{ botId: 'b', handle: 'bug', name: 'Bug', repos: ['sealos-apps/manta'], events: ['issues'] }] }))
    await new Promise((r) => setTimeout(r, 40))

    // Dispatch a private webhook for sealos-apps/manta
    const whBody = JSON.stringify({
      action: 'opened',
      installation: { id: 199869985 },
      repository: { full_name: 'sealos-apps/manta' },
      issue: { number: 42, title: 'Secret issue', state: 'open', body: 'confidential', user: { id: 4150905, login: 'cuisongliu', type: 'User' } },
    })
    const whRes = await fetch(`${base}/webhook`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-github-event': 'issues',
        'x-github-delivery': 'deliv-mt-1',
        'x-hub-signature-256': signWebhook(whBody, 'whsec_mt'),
      },
      body: whBody,
    })
    assert.equal(whRes.status, 202)
    await new Promise((r) => setTimeout(r, 60))

    assert.equal(strangerReceived.filter((m) => m.type === 'delivery').length, 0)
    assert.equal(ownerReceived.filter((m) => m.type === 'delivery').length, 1)

    // Stranger attempting WS reply on sealos-apps/manta must be rejected
    wsStranger.send(JSON.stringify({ type: 'reply', deliveryId: 'd1', repo: 'sealos-apps/manta', number: 42, installationId: 199869985, body: 'hijack' }))
    await new Promise((r) => setTimeout(r, 40))
    const replyErr = strangerReceived.find((m) => m.type === 'reply_result')
    assert.equal(replyErr?.ok, false)
    assert.match(replyErr?.error ?? '', /Forbidden/i)

    // Stranger's /v1/state must not leak sealos-apps/manta event or owner's hostId
    const strangerState = await (await fetch(`${base}/v1/state`, { headers: { authorization: `Bearer ${strangerTok}` } })).json()
    assert.equal(strangerState.recentEvents.length, 0)
    assert.ok(!strangerState.onlineHostIds.includes('owner-pc'))

    // Owner sees their own event and passes dryRun test-reply
    const ownerState = await (await fetch(`${base}/v1/state`, { headers: { authorization: `Bearer ${ownerTok}` } })).json()
    assert.equal(ownerState.recentEvents.length, 1)
    const okReply = await fetch(`${base}/v1/test-reply`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${ownerTok}` },
      body: JSON.stringify({ repo: 'sealos-apps/manta', number: 42, installationId: 199869985, dryRun: true }),
    })
    assert.equal(okReply.status, 200)

    wsStranger.close()
    wsOwner.close()

    // 4. Logout immediately revokes token
    await fetch(`${base}/v1/auth/logout`, { method: 'POST', headers: { authorization: `Bearer ${ownerTok}` } })
    const afterLogout = await fetch(`${base}/v1/state`, { headers: { authorization: `Bearer ${ownerTok}` } })
    assert.equal(afterLogout.status, 401)
  } finally {
    await app.close()
    await new Promise((resolve) => mockGh.close(resolve))
  }
})

test('resolvePrivateKeyPem supports file mount, base64 env, raw env, and reports missing file clearly', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kettu-pem-test-'))
  try {
    const sample = '-----BEGIN RSA PRIVATE KEY-----\nTEST\n-----END RSA PRIVATE KEY-----\n'
    const pemPath = path.join(dir, 'github-app.pem')
    fs.writeFileSync(pemPath, sample, 'utf8')

    assert.equal(resolvePrivateKeyPem({ GITHUB_APP_PRIVATE_KEY_FILE: pemPath }), sample)
    assert.equal(
      resolvePrivateKeyPem({ GITHUB_APP_PRIVATE_KEY_B64: Buffer.from(sample).toString('base64') }),
      sample,
    )
    assert.equal(resolvePrivateKeyPem({ GITHUB_APP_PRIVATE_KEY: sample }), sample)
    assert.throws(
      () => resolvePrivateKeyPem({ GITHUB_APP_PRIVATE_KEY_FILE: path.join(dir, 'missing.pem') }),
      /GITHUB_APP_PRIVATE_KEY_FILE/,
    )
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('ALLOWED_REACTIONS permits standard GitHub reactions and rejects invalid names', () => {
  for (const name of ['eyes', '+1', '-1', 'rocket', 'hooray', 'heart', 'laugh', 'confused']) {
    assert.equal(ALLOWED_REACTIONS.has(name), true)
  }
  assert.equal(ALLOWED_REACTIONS.has('bogus'), false)
  assert.equal(ALLOWED_REACTIONS.has(''), false)
})

test('removeAppReaction deletes only this app bot matching reaction', async () => {
  const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 })
  const privateKeyPem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
  const deleted = []
  const http = await import('node:http')
  const mockGh = http.createServer((req, res) => {
    if (req.method === 'POST' && req.url?.includes('/access_tokens')) {
      res.writeHead(201, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ token: 'ghs_test', expires_at: new Date(Date.now() + 3600_000).toISOString() }))
      return
    }
    if (req.method === 'GET' && req.url?.includes('/reactions')) {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify([
        { id: 101, content: 'eyes', user: { login: 'kettu-bot-for-github[bot]', type: 'Bot' } },
        { id: 102, content: 'eyes', user: { login: 'alice', type: 'User' } },
        { id: 103, content: '+1', user: { login: 'kettu-bot-for-github[bot]', type: 'Bot' } },
      ]))
      return
    }
    if (req.method === 'DELETE') {
      deleted.push(req.url)
      res.writeHead(204)
      res.end()
      return
    }
    res.writeHead(404)
    res.end()
  })
  await new Promise((resolve) => mockGh.listen(0, '127.0.0.1', resolve))
  const port = mockGh.address().port
  try {
    await removeAppReaction({
      appId: '123',
      privateKeyPem,
      installationId: 456,
      repo: 'sealos-apps/manta',
      number: 100,
      commentId: 789,
      content: 'eyes',
      appSlug: 'kettu-bot-for-github',
      apiBase: `http://127.0.0.1:${port}`,
    })
    assert.deepEqual(deleted, ['/repos/sealos-apps/manta/issues/comments/789/reactions/101'])
  } finally {
    await new Promise((resolve) => mockGh.close(resolve))
  }
})

test('renderLandingPageHtml shows Chinese intro, install/usage guide, escapes slug, and leaks no secrets', () => {
  const html = renderLandingPageHtml({
    origin: 'https://regokokhxkvd.usw-1.sealos.app',
    appConfigured: true,
    oauthConfigured: true,
    appSlug: 'kettu-bot-for-github',
    version: '0.1.0',
  })
  assert.match(html, /GitHub 实时助手/)
  assert.match(html, /@cuisongliu\/github-relay-bot/)
  assert.match(html, /快速上手（4 步）/)
  assert.doesNotMatch(html, /git clone/i)
  assert.match(html, /https:\/\/github\.com\/apps\/kettu-bot-for-github\/installations\/new/)
  assert.doesNotMatch(html, /RELAY_AUTH_TOKEN|GITHUB_WEBHOOK_SECRET|CLIENT_SECRET|PRIVATE_KEY/)

  const xss = renderLandingPageHtml({
    origin: 'https://example.com',
    appConfigured: false,
    oauthConfigured: false,
    appSlug: 'bad"><script>alert(1)</script>',
    version: '0.1.0',
  })
  assert.doesNotMatch(xss, /<script>alert\(1\)<\/script>/)
  assert.match(xss, /待完成配置/)
})

test('GET and HEAD / and /health return HTTP 200', async () => {
  const app = createRelayServer({
    dbPath: ':memory:',
    env: { RELAY_AUTH_TOKEN: 'tok-test', GITHUB_WEBHOOK_SECRET: 'sec-test' },
  })
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve))
  const port = app.server.address().port
  try {
    for (const p of ['/', '/health']) {
      const getRes = await fetch(`http://127.0.0.1:${port}${p}`, { method: 'GET' })
      assert.equal(getRes.status, 200)
      const headRes = await fetch(`http://127.0.0.1:${port}${p}`, { method: 'HEAD' })
      assert.equal(headRes.status, 200)
      assert.equal(await headRes.text(), '')
    }
  } finally {
    await app.close()
  }
})

test('sanitizeAssignees/sanitizeLabels and App assign/label helpers (including 404 idempotency)', async () => {
  assert.deepEqual(sanitizeAssignees(['@alice', 'ALICE', 'bad user!', 'bob']), ['alice', 'bob'])
  assert.deepEqual(sanitizeLabels([' bug ', 'BUG', 'needs triage', 'x'.repeat(60)]), ['bug', 'needs triage'])

  const kp = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 })
  const pem = kp.privateKey.export({ type: 'pkcs8', format: 'pem' })
  const calls = []
  const origFetch = globalThis.fetch
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), method: init?.method, body: init?.body ? JSON.parse(init.body) : null })
    if (String(url).includes('/access_tokens')) {
      return new Response(JSON.stringify({ token: 'ghs_test', expires_at: new Date(Date.now() + 600_000).toISOString() }), { status: 201 })
    }
    if (String(url).endsWith('/labels/missing')) {
      return new Response(JSON.stringify({ message: 'Label does not exist' }), { status: 404 })
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200 })
  }
  try {
    const base = { appId: '123', privateKeyPem: pem, installationId: 77, repo: 'sealos-apps/manta', number: 125, apiBase: 'https://api.example.test' }
    assert.deepEqual(await addAppAssignees({ ...base, assignees: ['@alice'] }), ['alice'])
    assert.deepEqual(await removeAppAssignees({ ...base, assignees: ['bob'] }), ['bob'])
    assert.deepEqual(await addAppReviewers({ ...base, reviewers: ['@carol'] }), ['carol'])
    assert.deepEqual(await removeAppReviewers({ ...base, reviewers: ['dave'] }), ['dave'])
    assert.deepEqual(await addAppLabels({ ...base, labels: ['bug', 'needs triage'] }), ['bug', 'needs triage'])
    assert.deepEqual(await removeAppLabels({ ...base, labels: ['missing', 'old'] }), ['missing', 'old'])

    const methods = calls.filter((c) => !c.url.includes('/access_tokens')).map((c) => [c.method, c.url.replace('https://api.example.test', ''), c.body])
    assert.deepEqual(methods, [
      ['POST', '/repos/sealos-apps/manta/issues/125/assignees', { assignees: ['alice'] }],
      ['DELETE', '/repos/sealos-apps/manta/issues/125/assignees', { assignees: ['bob'] }],
      ['POST', '/repos/sealos-apps/manta/pulls/125/requested_reviewers', { reviewers: ['carol'] }],
      ['DELETE', '/repos/sealos-apps/manta/pulls/125/requested_reviewers', { reviewers: ['dave'] }],
      ['POST', '/repos/sealos-apps/manta/issues/125/labels', { labels: ['bug', 'needs triage'] }],
      ['DELETE', '/repos/sealos-apps/manta/issues/125/labels/missing', null],
      ['DELETE', '/repos/sealos-apps/manta/issues/125/labels/old', null],
    ])
  } finally {
    globalThis.fetch = origFetch
  }
})
