const encoder = new TextEncoder()

/**
 * Constant-time string comparison to avoid timing side channels on bearer tokens
 * and webhook signatures.
 */
export function timingSafeEqualString(a: string, b: string): boolean {
  const bytesA = encoder.encode(a)
  const bytesB = encoder.encode(b)
  const len = Math.max(bytesA.length, bytesB.length)
  let diff = bytesA.length ^ bytesB.length
  for (let i = 0; i < len; i++) {
    diff |= (bytesA[i] ?? 0) ^ (bytesB[i] ?? 0)
  }
  return diff === 0
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i])
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

function textToBase64Url(text: string): string {
  return bytesToBase64Url(encoder.encode(text))
}

function hexToBytes(hex: string): Uint8Array | null {
  if (!/^[0-9a-f]+$/i.test(hex) || hex.length % 2 !== 0) return null
  const out = new Uint8Array(hex.length / 2)
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16)
  }
  return out
}

function bytesToHex(bytes: Uint8Array): string {
  let hex = ''
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0')
  }
  return hex
}

/**
 * Verifies GitHub's `X-Hub-Signature-256` webhook signature using Web Crypto HMAC-SHA256.
 */
export async function verifyGitHubSignature(
  rawBody: string,
  signatureHeader: string | null,
  webhookSecret: string,
): Promise<boolean> {
  if (!webhookSecret || !signatureHeader || !signatureHeader.startsWith('sha256=')) {
    return false
  }
  const providedHex = signatureHeader.slice('sha256='.length).trim().toLowerCase()
  const providedBytes = hexToBytes(providedHex)
  if (!providedBytes || providedBytes.length !== 32) return false

  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(webhookSecret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const expectedBuffer = await crypto.subtle.sign('HMAC', key, encoder.encode(rawBody))
  const expectedHex = bytesToHex(new Uint8Array(expectedBuffer))
  return timingSafeEqualString(expectedHex, providedHex)
}

/**
 * Parses a PKCS#8 PEM private key into DER bytes for Web Crypto RS256 import.
 * GitHub App downloads default to PKCS#1 (`BEGIN RSA PRIVATE KEY`); convert once
 * with `scripts/convert-pem.sh` (openssl pkcs8 -topk8 -nocrypt).
 */
export function pemToPkcs8Der(rawPem: string): ArrayBuffer {
  const normalized = rawPem.replace(/\\n/g, '\n').trim()
  if (normalized.includes('BEGIN RSA PRIVATE KEY')) {
    throw new Error(
      'GitHub App private key is in PKCS#1 format (BEGIN RSA PRIVATE KEY). Convert it to PKCS#8 with scripts/convert-pem.sh before storing GITHUB_APP_PRIVATE_KEY.',
    )
  }
  if (!normalized.includes('BEGIN PRIVATE KEY')) {
    throw new Error('GITHUB_APP_PRIVATE_KEY must be a PKCS#8 PEM starting with -----BEGIN PRIVATE KEY-----.')
  }
  const body = normalized
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\s+/g, '')
  const binary = atob(body)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes.buffer
}

/**
 * Creates a short-lived RS256 JWT for authenticating as the GitHub App.
 */
export async function createGitHubAppJwt(
  appId: string,
  privateKeyPem: string,
  nowSec: number = Math.floor(Date.now() / 1000),
): Promise<string> {
  if (!appId.trim()) throw new Error('Missing GITHUB_APP_ID.')
  const headerB64 = textToBase64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const payloadB64 = textToBase64Url(
    JSON.stringify({
      iat: nowSec - 60,
      exp: nowSec + 9 * 60,
      iss: appId.trim(),
    }),
  )
  const signingInput = `${headerB64}.${payloadB64}`

  const key = await crypto.subtle.importKey(
    'pkcs8',
    pemToPkcs8Der(privateKeyPem),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, encoder.encode(signingInput))
  return `${signingInput}.${bytesToBase64Url(new Uint8Array(sig))}`
}

/**
 * Validates `Authorization: Bearer <token>` using constant-time comparison.
 */
export function verifyBearerToken(authHeader: string | null, expectedToken: string): boolean {
  if (!expectedToken || !authHeader) return false
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim())
  if (!match) return false
  return timingSafeEqualString(match[1].trim(), expectedToken)
}
