# kettu-github-relay

Self-hosted **GitHub App + Cloudflare Worker (SQLite Durable Object + WebSocket Hibernation)** real-time relay paired with a **Kettu Bot channel plugin** (`github-relay-bot`).

Tracks development plan in [Issue #1](https://github.com/cuisongliu/kettu-github-relay/issues/1).

## Architecture

- **`worker/`** — Cloudflare Worker receiving GitHub webhooks (`X-Hub-Signature-256` verification + `X-GitHub-Delivery` idempotency), compacting payloads (≤ 16 KB), buffering offline deliveries in SQLite Durable Object storage, holding outbound WebSockets via the Hibernation API, and posting replies/reactions as `<app>[bot]` via RS256 JWT + cached Installation Tokens.
- **`plugin/`** — Kettu plugin (`bots.bridge`, `network.custom`, `system.open`) with a multiplexed outbound WS client, role-based untrusted content wrapping, and a sandboxed custom setup/status console (`+ detail fallback`).
- **`contracts/protocol.md`** — Shared HTTP and WebSocket contract.
- **`scripts/convert-pem.sh`** — Converts GitHub App PKCS#1 private keys to PKCS#8 for Web Crypto.

## Quick start

```bash
# 1. Run tests locally (no Cloudflare account needed)
cd worker && npm test
cd ../plugin && npm test

# 2. Deploy the Cloudflare Worker
cd ../worker
npx wrangler secret put RELAY_AUTH_TOKEN
npx wrangler deploy

# 3. Create your GitHub App in one click
# Open https://<your-worker>.workers.dev/setup
# Convert the downloaded PKCS#1 private key to PKCS#8:
../scripts/convert-pem.sh app.pem app.pkcs8.pem
npx wrangler secret put GITHUB_APP_ID
npx wrangler secret put GITHUB_WEBHOOK_SECRET
npx wrangler secret put GITHUB_APP_PRIVATE_KEY < app.pkcs8.pem
```

See [plugin/README.zh-CN.md](plugin/README.zh-CN.md) for Kettu plugin installation and data-flow notes.
