import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { botMatchesDelivery, normalizeEvents, normalizeRepo } from './protocol.mjs'

const RETENTION_MS = 24 * 60 * 60 * 1000
const MAX_PENDING = 200
const MAX_RECENT = 50

export class RelayStore {
  /** @param {string} dbPath */
  constructor(dbPath = ':memory:') {
    if (dbPath !== ':memory:') {
      const dir = path.dirname(dbPath)
      fs.mkdirSync(dir, { recursive: true })
      try {
        fs.accessSync(dir, fs.constants.W_OK)
      } catch {
        throw new Error(
          `Database directory "${dir}" is not writable by uid=${process.getuid?.() ?? 'unknown'}. Mount with fsGroup: 1000, use the updated image entrypoint, or set DATA_DIR to a writable path.`,
        )
      }
    }
    this.db = new DatabaseSync(dbPath)
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS seen_deliveries (
        delivery_id TEXT PRIMARY KEY,
        seen_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS pending_deliveries (
        delivery_id TEXT PRIMARY KEY,
        repo TEXT NOT NULL,
        event TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS recent_events (
        delivery_id TEXT PRIMARY KEY,
        event TEXT NOT NULL,
        action TEXT NOT NULL,
        repo TEXT NOT NULL,
        number INTEGER NOT NULL,
        author_login TEXT NOT NULL,
        status TEXT NOT NULL,
        created_at TEXT NOT NULL,
        ts INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS oauth_sessions (
        state TEXT PRIMARY KEY,
        session_code_hash TEXT NOT NULL,
        status TEXT NOT NULL,
        pickup_token TEXT,
        github_id TEXT,
        github_login TEXT,
        expires_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS auth_tokens (
        token_hash TEXT PRIMARY KEY,
        github_id TEXT NOT NULL,
        github_login TEXT NOT NULL,
        allowed_installations_json TEXT NOT NULL DEFAULT '[]',
        allowed_repos_json TEXT NOT NULL DEFAULT '[]',
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL
      );
    `)
    // Best-effort schema migration for existing SQLite databases created before multi-tenant scoping.
    for (const ddl of [
      "ALTER TABLE auth_tokens ADD COLUMN allowed_installations_json TEXT NOT NULL DEFAULT '[]'",
      "ALTER TABLE auth_tokens ADD COLUMN allowed_repos_json TEXT NOT NULL DEFAULT '[]'",
    ]) {
      try {
        this.db.exec(ddl)
      } catch {
        // Column already exists.
      }
    }
    this.stmtCheckSeen = this.db.prepare('SELECT 1 AS found FROM seen_deliveries WHERE delivery_id = ?')
    this.stmtMarkSeen = this.db.prepare('INSERT INTO seen_deliveries (delivery_id, seen_at) VALUES (?, ?)')
    this.stmtInsertPending = this.db.prepare(
      `INSERT OR IGNORE INTO pending_deliveries (delivery_id, repo, event, payload_json, created_at, attempts)
       VALUES (?, ?, ?, ?, ?, 0)`,
    )
    this.stmtListPending = this.db.prepare(
      'SELECT delivery_id, payload_json, attempts FROM pending_deliveries ORDER BY created_at ASC LIMIT 50',
    )
    this.stmtBumpAttempt = this.db.prepare('UPDATE pending_deliveries SET attempts = ? WHERE delivery_id = ?')
    this.stmtDeletePending = this.db.prepare('DELETE FROM pending_deliveries WHERE delivery_id = ?')
    this.stmtCountPending = this.db.prepare('SELECT COUNT(*) AS cnt FROM pending_deliveries')
    this.stmtUpsertRecent = this.db.prepare(
      `INSERT OR REPLACE INTO recent_events
       (delivery_id, event, action, repo, number, author_login, status, created_at, ts)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    this.stmtUpdateRecentStatus = this.db.prepare('UPDATE recent_events SET status = ? WHERE delivery_id = ?')
    this.stmtListRecent = this.db.prepare(
      `SELECT delivery_id, event, action, repo, number, author_login, status, created_at
       FROM recent_events ORDER BY ts DESC LIMIT 20`,
    )
  }

  pruneOld() {
    const now = Date.now()
    const cutoff = now - RETENTION_MS
    this.db.prepare('DELETE FROM seen_deliveries WHERE seen_at < ?').run(cutoff)
    this.db.prepare('DELETE FROM pending_deliveries WHERE created_at < ?').run(cutoff)
    this.db.prepare('DELETE FROM oauth_sessions WHERE expires_at < ?').run(now)
    this.db.prepare('DELETE FROM auth_tokens WHERE expires_at < ?').run(now)
    this.db
      .prepare(
        `DELETE FROM recent_events WHERE delivery_id NOT IN (
          SELECT delivery_id FROM recent_events ORDER BY ts DESC LIMIT ?
        )`,
      )
      .run(MAX_RECENT)
    this.db
      .prepare(
        `DELETE FROM pending_deliveries WHERE delivery_id NOT IN (
          SELECT delivery_id FROM pending_deliveries ORDER BY created_at DESC LIMIT ?
        )`,
      )
      .run(MAX_PENDING)
  }

  /** @param {string} deliveryId */
  isSeen(deliveryId) {
    return Boolean(this.stmtCheckSeen.get(deliveryId))
  }

  /** @param {string} deliveryId */
  markSeen(deliveryId) {
    this.stmtMarkSeen.run(deliveryId, Date.now())
  }

  /** @param {any} envelope @param {string} status */
  recordRecent(envelope, status) {
    this.stmtUpsertRecent.run(
      envelope.deliveryId,
      envelope.event,
      envelope.action,
      envelope.repo,
      envelope.number,
      envelope.authorLogin,
      status,
      envelope.createdAt,
      Date.now(),
    )
  }

  /** @param {any} envelope @param {string} payloadJson */
  enqueuePending(envelope, payloadJson) {
    this.stmtInsertPending.run(envelope.deliveryId, envelope.repo, envelope.event, payloadJson, Date.now())
  }

  listPending() {
    return this.stmtListPending.all()
  }

  /** @param {string} deliveryId @param {number} attempts */
  bumpAttempt(deliveryId, attempts) {
    this.stmtBumpAttempt.run(attempts, deliveryId)
  }

  /** @param {string} deliveryId @param {boolean} accepted */
  ack(deliveryId, accepted) {
    this.stmtDeletePending.run(deliveryId)
    this.stmtUpdateRecentStatus.run(accepted ? 'acked' : 'rejected', deliveryId)
  }

  getSummary() {
    this.pruneOld()
    const pendingDeliveries = Number(this.stmtCountPending.get()?.cnt ?? 0)
    const recentEvents = this.stmtListRecent.all().map((row) => ({
      deliveryId: String(row.delivery_id),
      event: String(row.event),
      action: String(row.action),
      repo: String(row.repo),
      number: Number(row.number),
      authorLogin: String(row.author_login),
      status: String(row.status),
      createdAt: String(row.created_at),
    }))
    return { pendingDeliveries, recentEvents }
  }

  /** @param {{ state: string; sessionCodeHash: string; ttlMs?: number }} params */
  createOAuthSession({ state, sessionCodeHash, ttlMs = 10 * 60_000 }) {
    this.pruneOld()
    this.db
      .prepare(
        `INSERT INTO oauth_sessions (state, session_code_hash, status, pickup_token, github_id, github_login, expires_at)
         VALUES (?, ?, 'pending', NULL, NULL, NULL, ?)`,
      )
      .run(state, sessionCodeHash, Date.now() + ttlMs)
  }

  /** @param {string} state */
  getOAuthSession(state) {
    this.pruneOld()
    return this.db
      .prepare('SELECT state, session_code_hash, status, pickup_token, github_id, github_login, expires_at FROM oauth_sessions WHERE state = ?')
      .get(state)
  }

  /** @param {{ state: string; status: 'ok' | 'denied'; pickupToken?: string | null; githubId?: string | null; githubLogin?: string | null }} params */
  completeOAuthSession({ state, status, pickupToken = null, githubId = null, githubLogin = null }) {
    this.db
      .prepare(
        `UPDATE oauth_sessions
         SET status = ?, pickup_token = ?, github_id = ?, github_login = ?
         WHERE state = ? AND status = 'pending'`,
      )
      .run(status, pickupToken, githubId, githubLogin, state)
  }

  /** @param {string} state */
  clearOAuthPickup(state) {
    this.db.prepare('UPDATE oauth_sessions SET pickup_token = NULL WHERE state = ?').run(state)
  }

  /** @param {{ tokenHash: string; githubId: string; githubLogin: string; allowedInstallations?: number[]; allowedRepos?: string[]; ttlMs?: number }} params */
  createAuthToken({ tokenHash, githubId, githubLogin, allowedInstallations = [], allowedRepos = [], ttlMs = 90 * 24 * 60 * 60_000 }) {
    const now = Date.now()
    const cleanInstalls = [...new Set(allowedInstallations.map(Number).filter((n) => Number.isFinite(n) && n > 0))]
    const cleanRepos = [...new Set(allowedRepos.map((r) => String(r).trim().toLowerCase()).filter(Boolean))]
    this.db
      .prepare(
        `INSERT INTO auth_tokens (token_hash, github_id, github_login, allowed_installations_json, allowed_repos_json, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(tokenHash, githubId, githubLogin, JSON.stringify(cleanInstalls), JSON.stringify(cleanRepos), now, now + ttlMs)
  }

  /** @param {string} tokenHash */
  verifyAuthTokenHash(tokenHash) {
    const row = this.db
      .prepare('SELECT token_hash, github_id, github_login, allowed_installations_json, allowed_repos_json, expires_at FROM auth_tokens WHERE token_hash = ?')
      .get(tokenHash)
    if (!row) return null
    if (Number(row.expires_at) < Date.now()) {
      this.db.prepare('DELETE FROM auth_tokens WHERE token_hash = ?').run(tokenHash)
      return null
    }
    /** @type {number[]} */
    let allowedInstallations = []
    /** @type {string[]} */
    let allowedRepos = []
    try {
      const parsedInst = JSON.parse(String(row.allowed_installations_json || '[]'))
      if (Array.isArray(parsedInst)) allowedInstallations = parsedInst.map(Number).filter((n) => Number.isFinite(n) && n > 0)
    } catch {
      allowedInstallations = []
    }
    try {
      const parsedRepos = JSON.parse(String(row.allowed_repos_json || '[]'))
      if (Array.isArray(parsedRepos)) allowedRepos = parsedRepos.map((r) => String(r).toLowerCase()).filter(Boolean)
    } catch {
      allowedRepos = []
    }
    return {
      githubId: String(row.github_id),
      githubLogin: String(row.github_login),
      allowedInstallations: new Set(allowedInstallations),
      allowedRepos: new Set(allowedRepos),
    }
  }

  /** @param {string} tokenHash */
  revokeAuthTokenHash(tokenHash) {
    this.db.prepare('DELETE FROM auth_tokens WHERE token_hash = ?').run(tokenHash)
  }

  close() {
    this.db.close()
  }
}

export class RelayHub {
  /** @param {RelayStore} store */
  constructor(store) {
    this.store = store
    /** @type {Map<import('ws').WebSocket, { hostId: string; bots: Array<{ botId: string; handle: string; name: string; repos: string[]; events: string[] }> }>} */
    this.clients = new Map()
  }

  /** @param {import('ws').WebSocket} ws @param {{ hostId: string; isOperator?: boolean; githubId?: string | null; allowedRepos?: Set<string> }} identity */
  register(ws, identity) {
    this.clients.set(ws, {
      hostId: String(identity.hostId || 'kettu-host').slice(0, 128),
      isOperator: Boolean(identity.isOperator),
      githubId: identity.githubId ?? null,
      allowedRepos: identity.allowedRepos ?? new Set(),
      bots: [],
    })
  }

  /** @param {import('ws').WebSocket} ws */
  unregister(ws) {
    this.clients.delete(ws)
  }

  /** @param {import('ws').WebSocket} ws @param {any} data */
  handleHello(ws, data) {
    const existing = this.clients.get(ws)
    if (!existing) return
    const hostId =
      typeof data.hostId === 'string' && data.hostId.trim()
        ? data.hostId.trim().slice(0, 128)
        : existing.hostId
    const rawBots = Array.isArray(data.bots) ? data.bots : []
    const bots = rawBots.slice(0, 32).map((b) => {
      const requested = Array.isArray(b?.repos)
        ? b.repos.map((r) => normalizeRepo(String(r ?? ''))).filter(Boolean)
        : []
      // For non-operator OAuth clients, strictly clamp bot subscriptions to server-verified repos.
      const repos = existing.isOperator
        ? requested
        : requested.length > 0
          ? requested.filter((r) => existing.allowedRepos.has(r.toLowerCase()))
          : [...existing.allowedRepos]
      return {
        botId: String(b?.botId ?? '').slice(0, 128),
        handle: String(b?.handle ?? '').slice(0, 64),
        name: String(b?.name ?? '').slice(0, 120),
        repos,
        events: normalizeEvents(b?.events),
      }
    })
    const clientState = { ...existing, hostId, bots }
    this.clients.set(ws, clientState)
    this.flushQueuedForSocket(ws, clientState)
  }

  /** @param {any} state @param {any} envelope */
  canClientReceive(state, envelope) {
    if (!state.isOperator && !state.allowedRepos.has(String(envelope.repo || '').toLowerCase())) {
      return false
    }
    return state.bots.some((bot) => botMatchesDelivery(bot, envelope))
  }

  /** @param {any} envelope */
  dispatchDelivery(envelope) {
    this.store.pruneOld()
    if (this.store.isSeen(envelope.deliveryId)) {
      return { status: 'deduped', matchedHosts: 0 }
    }
    this.store.markSeen(envelope.deliveryId)

    const payloadJson = JSON.stringify(envelope)
    let delivered = 0
    for (const [ws, state] of this.clients.entries()) {
      if (ws.readyState !== 1) continue
      if (!this.canClientReceive(state, envelope)) continue
      try {
        ws.send(payloadJson)
        delivered++
      } catch {
        // Leave for retry/queue if all sends fail.
      }
    }

    if (delivered > 0) {
      this.store.recordRecent(envelope, 'delivered')
      return { status: 'delivered', matchedHosts: delivered }
    }
    this.store.enqueuePending(envelope, payloadJson)
    this.store.recordRecent(envelope, 'queued')
    return { status: 'queued', matchedHosts: 0 }
  }

  /** @param {import('ws').WebSocket} ws @param {any} state */
  flushQueuedForSocket(ws, state) {
    if (ws.readyState !== 1) return
    for (const row of this.store.listPending()) {
      try {
        const envelope = JSON.parse(String(row.payload_json))
        if (!this.canClientReceive(state, envelope)) continue
        ws.send(String(row.payload_json))
        this.store.bumpAttempt(String(row.delivery_id), Number(row.attempts) + 1)
        this.store.recordRecent(envelope, 'delivered')
      } catch {
        // Leave queued for next reconnect.
      }
    }
  }

  /** @param {{ isOperator: boolean; githubId?: string | null; allowedRepos?: Set<string> }} [principal] */
  getState(principal) {
    const isOp = !principal || principal.isOperator
    const allowedRepos = principal?.allowedRepos ?? new Set()
    const onlineHostIds = [
      ...new Set(
        [...this.clients.values()]
          .filter((c) => isOp || (principal?.githubId && c.githubId === principal.githubId))
          .map((c) => c.hostId),
      ),
    ]
    const summary = this.store.getSummary()
    if (isOp) {
      return { onlineHostIds, ...summary }
    }
    return {
      onlineHostIds,
      pendingDeliveries: summary.recentEvents.filter((e) => e.status === 'queued' && allowedRepos.has(e.repo.toLowerCase())).length,
      recentEvents: summary.recentEvents.filter((e) => allowedRepos.has(e.repo.toLowerCase())),
    }
  }
}
