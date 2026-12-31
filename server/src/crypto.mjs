import crypto from 'node:crypto'

/**
 * Constant-time string comparison to avoid timing side channels.
 * @param {string} a
 * @param {string} b
 */
export function timingSafeEqualString(a, b) {
  const bufA = Buffer.from(a, 'utf8')
  const bufB = Buffer.from(b, 'utf8')
  const len = Math.max(bufA.length, bufB.length)
  let diff = bufA.length ^ bufB.length
  for (let i = 0; i < len; i++) {
    diff |= (bufA[i] ?? 0) ^ (bufB[i] ?? 0)
  }
  return diff === 0
}

/**
 * Validates `Authorization: Bearer <token>` using constant-time comparison.
 * @param {string | undefined | null} authHeader
 * @param {string} expectedToken
 */
export function verifyBearerToken(authHeader, expectedToken) {
  if (!expectedToken || !authHeader) return false
  const match = /^Bearer\s+(.+)$/i.exec(String(authHeader).trim())
  if (!match) return false
  return timingSafeEqualString(match[1].trim(), expectedToken)
}

/**
 * Validates browser setup authentication for `/setup` and `/setup/callback`.
 * Accepts either `Authorization: Bearer <RELAY_AUTH_TOKEN>` or HTTP Basic Auth
 * where the password equals `RELAY_AUTH_TOKEN` (any username, e.g. `admin`).
 * Never accepts tokens in query strings to prevent log/Referer leakage.
 * @param {string | undefined | null} authHeader
 * @param {string} expectedToken
 */
export function verifySetupAuth(authHeader, expectedToken) {
  if (!expectedToken || !authHeader) return false
  if (verifyBearerToken(authHeader, expectedToken)) return true
  const match = /^Basic\s+([A-Za-z0-9+/=]+)$/i.exec(String(authHeader).trim())
  if (!match) return false
  let decoded = ''
  try {
    decoded = Buffer.from(match[1], 'base64').toString('utf8')
  } catch {
    return false
  }
  const sep = decoded.indexOf(':')
  if (sep < 0) return false
  const password = decoded.slice(sep + 1)
  return timingSafeEqualString(password, expectedToken)
}

/** @param {string} value */
export function sha256Hex(value) {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex')
}

/** @param {number} [bytes] */
export function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url')
}

/**
 * Verifies GitHub's `X-Hub-Signature-256` webhook signature using Node.js HMAC-SHA256.
 * @param {Buffer | string} rawBody
 * @param {string | undefined | null} signatureHeader
 * @param {string} webhookSecret
 */
export function verifyGitHubSignature(rawBody, signatureHeader, webhookSecret) {
  if (!webhookSecret || !signatureHeader || !String(signatureHeader).startsWith('sha256=')) {
    return false
  }
  const providedHex = String(signatureHeader).slice('sha256='.length).trim().toLowerCase()
  if (!/^[0-9a-f]{64}$/.test(providedHex)) return false
  const expectedHex = crypto.createHmac('sha256', webhookSecret).update(rawBody).digest('hex')
  return timingSafeEqualString(expectedHex, providedHex)
}

/**
 * Normalizes a PEM key passed via environment variable (supports literal `\n` escapes).
 * Node.js `crypto.createSign` accepts BOTH PKCS#1 (`BEGIN RSA PRIVATE KEY`) and
 * PKCS#8 (`BEGIN PRIVATE KEY`) natively — no openssl conversion required!
 * @param {string} rawPem
 */
export function normalizePem(rawPem) {
  const normalized = String(rawPem ?? '').replace(/\\n/g, '\n').trim()
  if (!normalized.includes('PRIVATE KEY')) {
    throw new Error('GITHUB_APP_PRIVATE_KEY must be a valid PEM private key (PKCS#1 or PKCS#8).')
  }
  return normalized
}

/** @param {unknown} obj */
function base64UrlJson(obj) {
  return Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url')
}

/**
 * Creates a short-lived RS256 JWT for authenticating as the GitHub App.
 * Works natively with both PKCS#1 and PKCS#8 RSA private keys.
 * @param {string} appId
 * @param {string} privateKeyPem
 * @param {number} [nowSec]
 */
export function createGitHubAppJwt(appId, privateKeyPem, nowSec = Math.floor(Date.now() / 1000)) {
  if (!String(appId ?? '').trim()) {
    throw new Error('Missing GITHUB_APP_ID.')
  }
  const headerB64 = base64UrlJson({ alg: 'RS256', typ: 'JWT' })
  const payloadB64 = base64UrlJson({
    iat: nowSec - 60,
    exp: nowSec + 9 * 60,
    iss: String(appId).trim(),
  })
  const signingInput = `${headerB64}.${payloadB64}`
  const key = normalizePem(privateKeyPem)
  const signature = crypto.createSign('RSA-SHA256').update(signingInput).end().sign(key, 'base64url')
  return `${signingInput}.${signature}`
}
