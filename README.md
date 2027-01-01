# kettu-github-relay

Self-hosted **GitHub App + Node.js Relay Server (Sealos App Launchpad / Docker + `node:sqlite`)** real-time webhook relay paired with a **Kettu Bot channel plugin** (`github-relay-bot`).

Tracks development plan in [Issue #1](https://github.com/cuisongliu/kettu-github-relay/issues/1).

## Architecture

- **`server/`** — Lightweight Node.js 22+ container (`node:http` + `node:crypto` + `node:sqlite` + `ws`) receiving GitHub webhooks (`X-Hub-Signature-256` verification + `X-GitHub-Delivery` idempotency), compacting payloads (≤ 16 KB), buffering offline deliveries in SQLite, holding outbound WebSockets from Kettu plugins, and posting replies/reactions as `<app>[bot]` via RS256 JWT + cached Installation Tokens. Accepts **both PKCS#1 and PKCS#8** GitHub App private keys natively (no OpenSSL conversion required).
- **`plugin/`** — Kettu plugin (`bots.bridge`, `network.custom`, `system.open`) with a multiplexed outbound WS client, `olderKettu` compatibility guard, role-based untrusted content wrapping, and a sandboxed custom setup/status console (`+ detail fallback`).
- **`contracts/protocol.md`** — Shared HTTP and WebSocket contract.
- **`.github/workflows/server-image.yml`** — Builds and publishes `ghcr.io/cuisongliu/kettu-github-relay` for Sealos App Launchpad.

## Quick start (Sealos App Launchpad)

1. Push to GitHub so GitHub Actions publishes `ghcr.io/cuisongliu/kettu-github-relay:sha-<commit>` (or `latest`), or build locally from `server/Dockerfile`.
2. In **Sealos App Launchpad**, create a new app:
   - Image: `ghcr.io/cuisongliu/kettu-github-relay:latest` (ensure public visibility in GHCR, or provide pull credentials)
   - Container port: `8080` (enable **Public Access / 公网访问** to get your HTTPS domain)
   - Resources: `0.1 CPU / 256 MiB` is plenty for personal/small-team usage
   - Optional Volume: mount a small PVC at `/data` to persist offline SQLite queue across restarts
   - Initial environment variables:
     - `RELAY_AUTH_TOKEN`: output of `openssl rand -hex 32`
     - `PUBLIC_URL`: your Sealos public HTTPS URL (no trailing slash)
     - *(China region tip)* If your Pod needs a proxy to reach `api.github.com`, set `GITHUB_API_BASE` or `HTTPS_PROXY` + `NODE_USE_ENV_PROXY=1`.
3. Open `https://<your-sealos-domain>/setup` in your browser (HTTP Basic Auth: any username such as `admin`, password = `RELAY_AUTH_TOKEN`). Optionally enter an organization name and toggle `public` to create the GitHub App in one click (Manifest flow).
4. Copy `APP_SLUG`, `GITHUB_APP_ID`, `GITHUB_WEBHOOK_SECRET`, and the private key (supports **mounted file** `GITHUB_APP_PRIVATE_KEY_FILE=/etc/secrets/github-app.pem`, single-line Base64 `GITHUB_APP_PRIVATE_KEY_B64`, or `GITHUB_APP_PRIVATE_KEY` with `\n` escapes; PKCS#1 and PKCS#8 both work natively) into Sealos and restart the app.
5. Install the GitHub App onto your target repositories.

## Local tests

```bash
cd server && npm install && npm test
cd ../plugin && npm test
```

See [plugin/README.zh-CN.md](plugin/README.zh-CN.md) for Kettu plugin installation and data-flow notes.
