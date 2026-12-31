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
import { renderManifestCallbackHtml, renderManifestSetupHtml } from '../src/github.mjs'
import { createRelayServer } from '../src/index.mjs'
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
        body: `@dev ${'中文测试🚀'.repeat(4000)}`,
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
  assert.equal(extractMentionHandle('```\n@skip\n``` `@skip2`'), null)
  assert.equal(botMatchesDelivery({ repos: ['cuisongliu/kettu-github-relay'], events: ['issue_comment'] }, env), true)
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
