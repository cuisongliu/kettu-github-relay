import assert from 'node:assert/strict'
import test from 'node:test'
import {
  createGitHubAppJwt,
  pemToPkcs8Der,
  timingSafeEqualString,
  verifyBearerToken,
  verifyGitHubSignature,
} from '../src/crypto.ts'
import { renderManifestCallbackHtml, renderManifestSetupHtml } from '../src/github.ts'
import {
  botMatchesDelivery,
  compactWebhookEvent,
  extractMentionHandle,
  MAX_DELIVERY_BYTES,
} from '../src/protocol.ts'

async function hmacSha256Header(body, secret) {
  const enc = new TextEncoder()
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const buf = await crypto.subtle.sign('HMAC', key, enc.encode(body))
  const hex = [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
  return `sha256=${hex}`
}

test('timingSafeEqualString and verifyBearerToken', () => {
  assert.equal(timingSafeEqualString('abc', 'abc'), true)
  assert.equal(timingSafeEqualString('abc', 'abd'), false)
  assert.equal(timingSafeEqualString('abc', 'abcd'), false)
  assert.equal(verifyBearerToken('Bearer top-secret', 'top-secret'), true)
  assert.equal(verifyBearerToken('bearer top-secret', 'top-secret'), true)
  assert.equal(verifyBearerToken('Bearer wrong', 'top-secret'), false)
  assert.equal(verifyBearerToken(null, 'top-secret'), false)
})

test('verifyGitHubSignature accepts valid HMAC and rejects tampered/missing signatures', async () => {
  const secret = 'whsec_test_123456'
  const payload = JSON.stringify({ action: 'opened', number: 7 })
  const header = await hmacSha256Header(payload, secret)

  assert.equal(await verifyGitHubSignature(payload, header, secret), true)
  assert.equal(await verifyGitHubSignature(payload + ' ', header, secret), false)
  assert.equal(await verifyGitHubSignature(payload, 'sha256=deadbeef', secret), false)
  assert.equal(await verifyGitHubSignature(payload, null, secret), false)
})

test('pemToPkcs8Der rejects PKCS#1 with actionable conversion hint', () => {
  assert.throws(
    () => pemToPkcs8Der('-----BEGIN RSA PRIVATE KEY-----\nAAAA\n-----END RSA PRIVATE KEY-----'),
    /PKCS#1.*convert-pem\.sh/i,
  )
})

test('createGitHubAppJwt produces verifiable RS256 JWT from real RSA keypair', async () => {
  const kp = await crypto.subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['sign', 'verify'],
  )
  const pkcs8 = await crypto.subtle.exportKey('pkcs8', kp.privateKey)
  const b64 = Buffer.from(pkcs8).toString('base64').match(/.{1,64}/g).join('\n')
  const pem = `-----BEGIN PRIVATE KEY-----\n${b64}\n-----END PRIVATE KEY-----`

  const jwt = await createGitHubAppJwt('123456', pem, 1_700_000_000)
  const parts = jwt.split('.')
  assert.equal(parts.length, 3)

  const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'))
  const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'))
  assert.equal(header.alg, 'RS256')
  assert.equal(claims.iss, '123456')
  assert.equal(claims.iat, 1_699_999_940)
  assert.equal(claims.exp, 1_700_000_540)

  const sig = Buffer.from(parts[2], 'base64url')
  const ok = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    kp.publicKey,
    sig,
    new TextEncoder().encode(`${parts[0]}.${parts[1]}`),
  )
  assert.equal(ok, true)
})

test('compactWebhookEvent trims oversized unicode bodies strictly under 16 KB and maps roles', () => {
  const hugeBody = '中文测试内容🚀'.repeat(4000)
  const envelope = compactWebhookEvent({
    deliveryId: 'deliv-1',
    event: 'issue_comment',
    payload: {
      action: 'created',
      installation: { id: 99 },
      repository: { full_name: 'cuisongliu/kettu-github-relay', html_url: 'https://github.com/cuisongliu/kettu-github-relay' },
      issue: { number: 12, title: 'Fix relay', state: 'open', labels: [{ name: 'bug' }] },
      comment: {
        id: 555,
        body: `@dev 请看一下 ${hugeBody}`,
        html_url: 'https://github.com/cuisongliu/kettu-github-relay/issues/12#issuecomment-555',
        created_at: '2026-12-31T10:00:00Z',
        author_association: 'COLLABORATOR',
        user: { id: 777, login: 'teammate', type: 'User' },
      },
    },
    ownerGithubIds: new Set(['111']),
    appSlug: 'kettu-relay',
  })

  assert.ok(envelope)
  assert.equal(envelope.authorRole, 'maintainer')
  assert.equal(envelope.fromBot, false)
  assert.equal(envelope.mentionHandle, 'dev')
  assert.equal(envelope.commentId, 555)
  assert.ok(new TextEncoder().encode(JSON.stringify(envelope)).byteLength <= MAX_DELIVERY_BYTES)
})

test('compactWebhookEvent flags bot authors and owner ids', () => {
  const botEnv = compactWebhookEvent({
    deliveryId: 'deliv-bot',
    event: 'issues',
    payload: {
      action: 'opened',
      repository: { full_name: 'owner/repo' },
      issue: {
        number: 1,
        title: 'Auto issue',
        state: 'open',
        body: 'hi',
        user: { id: 2, login: 'my-app[bot]', type: 'Bot' },
      },
    },
    appSlug: 'my-app',
  })
  assert.equal(botEnv?.fromBot, true)
  assert.equal(botEnv?.authorRole, 'other')

  const ownerEnv = compactWebhookEvent({
    deliveryId: 'deliv-owner',
    event: 'workflow_run',
    payload: {
      action: 'completed',
      repository: { full_name: 'owner/repo' },
      sender: { id: 42, login: 'cuisongliu', type: 'User' },
      workflow_run: { name: 'CI', conclusion: 'failure', head_branch: 'main', html_url: 'https://github.com/owner/repo/actions/runs/1', pull_requests: [{ number: 9 }] },
    },
    ownerGithubIds: new Set(['42']),
  })
  assert.equal(ownerEnv?.authorRole, 'owner')
  assert.equal(ownerEnv?.number, 9)
  assert.match(ownerEnv?.summary ?? '', /failure/)
})

test('extractMentionHandle ignores mentions inside code blocks', () => {
  assert.equal(extractMentionHandle('```\n@ignored\n``` and `@also_ignored`'), null)
  assert.equal(extractMentionHandle('```js\n@nope\n```\nhey @dev check this', ['dev']), 'dev')
})

test('botMatchesDelivery respects repo and event filters', () => {
  const base = {
    type: 'delivery',
    deliveryId: 'd',
    event: 'issue_comment',
    action: 'created',
    installationId: 1,
    repo: 'Owner/Repo',
    number: 1,
    title: 't',
    state: 'open',
    labels: [],
    commentId: 2,
    authorId: '1',
    authorLogin: 'a',
    authorRole: 'owner',
    fromBot: false,
    mentionHandle: null,
    summary: '',
    url: '',
    createdAt: '',
  }
  assert.equal(botMatchesDelivery({ botId: '1', handle: 'h', name: 'n', repos: ['owner/repo'], events: ['issue_comment'] }, base), true)
  assert.equal(botMatchesDelivery({ botId: '1', handle: 'h', name: 'n', repos: [], events: ['issues'] }, base), false)
  assert.equal(botMatchesDelivery({ botId: '1', handle: 'h', name: 'n', repos: [], events: [] }, base), true)
})

test('manifest HTML builders escape values and point to webhook/callback endpoints', () => {
  const setupHtml = renderManifestSetupHtml('https://relay.example.com')
  assert.ok(setupHtml.includes('https://github.com/settings/apps/new'))
  assert.ok(setupHtml.includes('https://relay.example.com/webhook'))
  assert.ok(setupHtml.includes('/setup/callback'))

  const cbHtml = renderManifestCallbackHtml({
    id: 123,
    slug: 'my<bot>',
    webhook_secret: 'sec<1>',
    pem: '-----BEGIN RSA PRIVATE KEY-----\nX\n-----END RSA PRIVATE KEY-----',
  })
  assert.ok(!cbHtml.includes('my<bot>'))
  assert.ok(cbHtml.includes('my&lt;bot&gt;'))
  assert.ok(cbHtml.includes('scripts/convert-pem.sh'))
})
