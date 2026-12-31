# Relay Server ↔ Kettu Plugin Protocol (v1)

This document defines the HTTP and WebSocket contract between the self-hosted Sealos / Docker Node.js relay server (`server/`) and the Kettu Bot channel plugin (`plugin/`).

## Authentication

All `/v1/*` endpoints require `Authorization: Bearer <RELAY_AUTH_TOKEN>`.
`/setup` and `/setup/callback` also require `RELAY_AUTH_TOKEN` (HTTP Basic Auth with any username and `RELAY_AUTH_TOKEN` as password, or `Bearer`), failing closed with `503` if unset.

- HTTP: `Authorization: Bearer <RELAY_AUTH_TOKEN>`
- WebSocket (`/v1/host?hostId=<id>`): `Authorization: Bearer <RELAY_AUTH_TOKEN>` header during upgrade

`/health` returns non-sensitive status only. `/webhook` verifies GitHub's `X-Hub-Signature-256` HMAC-SHA256 signature using `GITHUB_WEBHOOK_SECRET` and deduplicates by `X-GitHub-Delivery`.

## HTTP Endpoints

- `GET /health` → `{ ok, version, runtime, appConfigured, appSlug }`
- `GET /setup` → HTML page submitting a GitHub App Manifest (`POST https://github.com/settings/apps/new`)
- `GET /setup/callback?code=...` → Exchanges manifest code for App credentials and instructs the operator to save them in Sealos App Launchpad env vars (no secrets logged or persisted)
- `POST /webhook` → GitHub App webhook receiver (returns `202 Accepted` or `401 Unauthorized`)
- `GET /v1/state` → `{ version, runtime, appConfigured, appSlug, setupUrl, installUrl, installations[], onlineHostIds[], pendingDeliveries, recentEvents[] }`
- `GET /v1/installations` → `{ installations[], appConfigured }`
- `POST /v1/test-reply` → `{ repo, number, installationId, dryRun?, text? }` dry-check / optional test comment (only when `dryRun: false`)
- `GET /v1/host?hostId=<id>` → WebSocket upgrade to the SQLite-backed `RelayHub`

## WebSocket Messages

### Plugin → Server

1. `hello`
   ```json
   {
     "type": "hello",
     "hostId": "my-mac",
     "bots": [
       {
         "botId": "bot-123",
         "handle": "dev",
         "name": "Dev Bot",
         "repos": ["owner/repo"],
         "events": ["issues", "issue_comment", "pull_request"]
       }
     ]
   }
   ```
2. `ping` → `{ "type": "ping" }`
3. `ack` → `{ "type": "ack", "deliveryId": "gh-delivery-uuid", "status": "accepted" | "rejected", "reason"?: "..." }`
4. `reply`
   ```json
   {
     "type": "reply",
     "deliveryId": "gh-delivery-uuid",
     "repo": "owner/repo",
     "number": 42,
     "installationId": 123456,
     "reaction": "eyes",
     "commentId": 987654,
     "body": "Optional markdown reply body"
   }
   ```

### Server → Plugin

1. `pong` → `{ "type": "pong", "ts": 1700000000000 }`
2. `delivery` (strictly compacted to ≤ 16 KB, well under Kettu's 256 KB WS message limit):
   ```json
   {
     "type": "delivery",
     "deliveryId": "gh-delivery-uuid",
     "event": "issue_comment",
     "action": "created",
     "installationId": 123456,
     "repo": "owner/repo",
     "number": 42,
     "title": "Issue or PR title",
     "state": "open",
     "labels": ["bug"],
     "commentId": 987654,
     "authorId": "12345",
     "authorLogin": "alice",
     "authorRole": "owner",
     "fromBot": false,
     "mentionHandle": "dev",
     "summary": "Trimmed plain text body or event summary",
     "url": "https://github.com/owner/repo/issues/42#issuecomment-987654",
     "createdAt": "2026-12-31T00:00:00Z"
   }
   ```
3. `reply_result` → `{ "type": "reply_result", "deliveryId": "...", "ok": true }` (or `ok: false, error: "..."`)
