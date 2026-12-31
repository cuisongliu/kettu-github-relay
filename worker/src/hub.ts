import { DurableObject } from 'cloudflare:workers'
import { addAppEyesReaction, postAppComment } from './github.ts'
import {
  botMatchesDelivery,
  normalizeEvents,
  normalizeRepo,
  type BotRegistration,
  type DeliveryEnvelope,
  type RecentEventSummary,
} from './protocol.ts'

export interface Env {
  RELAY_HUB: DurableObjectNamespace<RelayHub>
  RELAY_AUTH_TOKEN: string
  GITHUB_APP_ID?: string
  GITHUB_APP_PRIVATE_KEY?: string
  GITHUB_WEBHOOK_SECRET?: string
  APP_SLUG?: string
  OWNER_GITHUB_IDS?: string
}

interface HostAttachment {
  hostId: string
  bots: BotRegistration[]
}

const RETENTION_MS = 24 * 60 * 60 * 1000
const MAX_PENDING = 200
const MAX_RECENT = 50

/**
 * SQLite-backed Durable Object acting as the stateful WebSocket relay hub.
 * Uses the WebSocket Hibernation API so idle host connections incur zero GB-s duration charges.
 */
export class RelayHub extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    this.ctx.storage.sql.exec(`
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
    `)
  }

  private pruneOld(): void {
    const cutoff = Date.now() - RETENTION_MS
    this.ctx.storage.sql.exec('DELETE FROM seen_deliveries WHERE seen_at < ?', cutoff)
    this.ctx.storage.sql.exec('DELETE FROM pending_deliveries WHERE created_at < ?', cutoff)
    this.ctx.storage.sql.exec(
      `DELETE FROM recent_events WHERE delivery_id NOT IN (
        SELECT delivery_id FROM recent_events ORDER BY ts DESC LIMIT ?
      )`,
      MAX_RECENT,
    )
    this.ctx.storage.sql.exec(
      `DELETE FROM pending_deliveries WHERE delivery_id NOT IN (
        SELECT delivery_id FROM pending_deliveries ORDER BY created_at DESC LIMIT ?
      )`,
      MAX_PENDING,
    )
  }

  private readAttachment(ws: WebSocket): HostAttachment {
    const raw = ws.deserializeAttachment() as HostAttachment | null
    if (raw && typeof raw.hostId === 'string' && Array.isArray(raw.bots)) return raw
    return { hostId: 'unknown', bots: [] }
  }

  private recordRecent(envelope: DeliveryEnvelope, status: RecentEventSummary['status']): void {
    this.ctx.storage.sql.exec(
      `INSERT OR REPLACE INTO recent_events
       (delivery_id, event, action, repo, number, author_login, status, created_at, ts)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)

    if (url.pathname === '/ws') {
      const hostId = (url.searchParams.get('hostId') || 'kettu-host').slice(0, 128)
      const pair = new WebSocketPair()
      const [client, server] = Object.values(pair)
      this.ctx.acceptWebSocket(server, [hostId])
      server.serializeAttachment({ hostId, bots: [] } satisfies HostAttachment)
      return new Response(null, { status: 101, webSocket: client })
    }

    if (url.pathname === '/dispatch' && request.method === 'POST') {
      const envelope = (await request.json()) as DeliveryEnvelope
      const result = this.dispatchDelivery(envelope)
      return Response.json(result)
    }

    if (url.pathname === '/state' && request.method === 'GET') {
      this.pruneOld()
      const sockets = this.ctx.getWebSockets()
      const onlineHostIds = [...new Set(sockets.map((ws) => this.readAttachment(ws).hostId))]
      const pendingCount = Number(
        this.ctx.storage.sql.exec('SELECT COUNT(*) AS cnt FROM pending_deliveries').one()?.cnt ?? 0,
      )
      const recentEvents = this.ctx.storage.sql
        .exec(
          `SELECT delivery_id, event, action, repo, number, author_login, status, created_at
           FROM recent_events ORDER BY ts DESC LIMIT 20`,
        )
        .toArray()
        .map((row) => ({
          deliveryId: String(row.delivery_id),
          event: String(row.event),
          action: String(row.action),
          repo: String(row.repo),
          number: Number(row.number),
          authorLogin: String(row.author_login),
          status: String(row.status) as RecentEventSummary['status'],
          createdAt: String(row.created_at),
        }))
      return Response.json({ onlineHostIds, pendingDeliveries: pendingCount, recentEvents })
    }

    return new Response('Not Found', { status: 404 })
  }

  private dispatchDelivery(envelope: DeliveryEnvelope): { status: 'deduped' | 'delivered' | 'queued'; matchedHosts: number } {
    this.pruneOld()
    const seen = this.ctx.storage.sql
      .exec('SELECT 1 AS found FROM seen_deliveries WHERE delivery_id = ?', envelope.deliveryId)
      .toArray()
    if (seen.length > 0) {
      return { status: 'deduped', matchedHosts: 0 }
    }
    this.ctx.storage.sql.exec(
      'INSERT INTO seen_deliveries (delivery_id, seen_at) VALUES (?, ?)',
      envelope.deliveryId,
      Date.now(),
    )

    const payloadJson = JSON.stringify(envelope)
    const sockets = this.ctx.getWebSockets()
    let delivered = 0

    for (const ws of sockets) {
      const att = this.readAttachment(ws)
      const matched = att.bots.some((bot) => botMatchesDelivery(bot, envelope))
      if (!matched) continue
      try {
        ws.send(payloadJson)
        delivered++
      } catch {
        // Socket may be closing; fall through to queue below if nobody received it.
      }
    }

    if (delivered > 0) {
      this.recordRecent(envelope, 'delivered')
      return { status: 'delivered', matchedHosts: delivered }
    }

    this.ctx.storage.sql.exec(
      `INSERT OR IGNORE INTO pending_deliveries (delivery_id, repo, event, payload_json, created_at, attempts)
       VALUES (?, ?, ?, ?, ?, 0)`,
      envelope.deliveryId,
      envelope.repo,
      envelope.event,
      payloadJson,
      Date.now(),
    )
    this.recordRecent(envelope, 'queued')
    return { status: 'queued', matchedHosts: 0 }
  }

  private flushQueuedForSocket(ws: WebSocket, att: HostAttachment): void {
    const rows = this.ctx.storage.sql
      .exec('SELECT delivery_id, payload_json, attempts FROM pending_deliveries ORDER BY created_at ASC LIMIT 50')
      .toArray()
    for (const row of rows) {
      try {
        const envelope = JSON.parse(String(row.payload_json)) as DeliveryEnvelope
        if (!att.bots.some((bot) => botMatchesDelivery(bot, envelope))) continue
        ws.send(String(row.payload_json))
        this.ctx.storage.sql.exec(
          'UPDATE pending_deliveries SET attempts = ? WHERE delivery_id = ?',
          Number(row.attempts) + 1,
          String(row.delivery_id),
        )
        this.recordRecent(envelope, 'delivered')
      } catch {
        // Leave item queued for retry on next reconnect.
      }
    }
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== 'string') return
    let data: Record<string, any>
    try {
      data = JSON.parse(message)
    } catch {
      return
    }

    if (data.type === 'ping') {
      ws.send(JSON.stringify({ type: 'pong', ts: Date.now() }))
      return
    }

    if (data.type === 'hello') {
      const hostId = typeof data.hostId === 'string' && data.hostId.trim() ? data.hostId.trim().slice(0, 128) : 'kettu-host'
      const rawBots = Array.isArray(data.bots) ? data.bots : []
      const bots: BotRegistration[] = rawBots.slice(0, 32).map((b: any) => ({
        botId: String(b?.botId ?? '').slice(0, 128),
        handle: String(b?.handle ?? '').slice(0, 64),
        name: String(b?.name ?? '').slice(0, 120),
        repos: Array.isArray(b?.repos)
          ? b.repos.map((r: unknown) => normalizeRepo(String(r ?? ''))).filter((r: string | null): r is string => Boolean(r))
          : [],
        events: normalizeEvents(b?.events),
      }))
      const att: HostAttachment = { hostId, bots }
      ws.serializeAttachment(att)
      this.flushQueuedForSocket(ws, att)
      return
    }

    if (data.type === 'ack' && typeof data.deliveryId === 'string') {
      const accepted = data.status === 'accepted'
      this.ctx.storage.sql.exec('DELETE FROM pending_deliveries WHERE delivery_id = ?', data.deliveryId)
      this.ctx.storage.sql.exec(
        'UPDATE recent_events SET status = ? WHERE delivery_id = ?',
        accepted ? 'acked' : 'rejected',
        data.deliveryId,
      )
      return
    }

    if (data.type === 'reply') {
      const deliveryId = typeof data.deliveryId === 'string' ? data.deliveryId : ''
      const repo = normalizeRepo(typeof data.repo === 'string' ? data.repo : '')
      const num = Number(data.number ?? 0)
      const installationId = Number(data.installationId ?? 0)
      if (!repo || !Number.isFinite(num) || num <= 0 || !installationId) {
        ws.send(JSON.stringify({ type: 'reply_result', deliveryId, ok: false, error: 'Invalid reply target or installationId' }))
        return
      }
      if (!this.env.GITHUB_APP_ID || !this.env.GITHUB_APP_PRIVATE_KEY) {
        ws.send(JSON.stringify({ type: 'reply_result', deliveryId, ok: false, error: 'GitHub App credentials not configured on Worker' }))
        return
      }
      try {
        if (data.reaction === 'eyes') {
          await addAppEyesReaction({
            appId: this.env.GITHUB_APP_ID,
            privateKeyPem: this.env.GITHUB_APP_PRIVATE_KEY,
            installationId,
            repo,
            number: num,
            commentId: typeof data.commentId === 'number' ? data.commentId : null,
          })
        } else if (typeof data.body === 'string' && data.body.trim()) {
          await postAppComment({
            appId: this.env.GITHUB_APP_ID,
            privateKeyPem: this.env.GITHUB_APP_PRIVATE_KEY,
            installationId,
            repo,
            number: num,
            body: data.body.trim(),
          })
        }
        ws.send(JSON.stringify({ type: 'reply_result', deliveryId, ok: true }))
      } catch (err) {
        const messageText = err instanceof Error ? err.message : String(err)
        ws.send(JSON.stringify({ type: 'reply_result', deliveryId, ok: false, error: messageText }))
      }
    }
  }

  webSocketClose(ws: WebSocket, code: number, reason: string): void {
    try {
      ws.close(code, reason)
    } catch {
      // Ignore already-closed sockets.
    }
  }
}
