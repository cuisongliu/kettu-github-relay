# kettu-github-relay

English | [简体中文](README.zh-CN.md)

Self-hosted **GitHub App + Node.js Relay Server (Sealos App Launchpad / Docker + `node:sqlite`)** real-time webhook relay paired with a **Kettu Bot channel plugin** (`github-relay-bot`).

Tracks the development plan in [Issue #1](https://github.com/cuisongliu/kettu-github-relay/issues/1).

## Highlights (v0.6.0)

- **Clean install**: Installing the plugin only installs the plugin — zero login cards on the plugin page and zero network calls on load.
- **Sidebar console (`sidebar.page`) + Command palette action (`open-console`)**: Sign in once with GitHub OAuth (zero manual URL/Token entry), browse authorized orgs/repos, and inspect live webhook deliveries.
- **Per-Bot independent repository selection**: Switch between connected Bots (`@plugin`, `@bug`, etc.) in the sidebar console to pick **different repositories for each Bot**, or fill the optional `repos` field in the Bot channel modal. All Bots share one OAuth session and one outbound WebSocket, while deliveries are strictly routed per Bot.
- **Native Kettu Bot controls preserved**: Uses `botChannels[].connection` so Kettu keeps **Who may ask (roles)** and **Agent & model** overrides per Bot, while `bots.channelStatus` shows live online status and each Bot's active repo scope right inside the channel row.
- **Multi-tenant safe**: Any GitHub user can sign in; the server verifies `/user/installations` and strictly isolates `/v1/state`, WebSocket deliveries, and replies to each user's authorized repositories.

## How to install the plugin

Because this repository is a monorepo (`plugin/` + `server/`), make sure to install the **`plugin/` subdirectory** (not the repository root):

### Option 1: Install from a local folder (recommended)

1. Clone this repository:
   ```bash
   git clone https://github.com/cuisongliu/kettu-github-relay.git
   ```
2. In Kettu, open **Marketplace › Add › From a folder or file…** and select `kettu-github-relay/plugin`.
3. Review the permissions (`bots.bridge`, `network:regokokhxkvd.usw-1.sealos.app`, `system.open`) and click **Install**.
4. Installing the plugin is completely passive — it does **not** prompt for login or make network requests during installation.

> **Updating later**: Run `git pull` inside the clone, then open the plugin's menu in Kettu and click **Reload**. Settings, secrets, and local storage are preserved. (Local folder installs do not auto-update.)

### Option 2: Let a Kettu Agent install it

In any Kettu chat with local folder access, share the path to `kettu-github-relay/plugin` and ask the agent to install it (`install_extension`). You will confirm the permission card once.

> **Note**: Until published to the Kettu Marketplace, install from the cloned `plugin/` folder above.

## How to use in Kettu

1. **Sign in once with GitHub**
   - Open the **GitHub** page in Kettu's left sidebar (or run **Open GitHub Relay Console** from Search / Command Palette).
   - Click **Sign in with GitHub** and complete authorization in your browser.
   - To add/remove authorized organizations or repositories on GitHub, click **Manage on GitHub**.
2. **Add GitHub to one or more Bots**
   - Open any Bot's **Settings › External Channels › + Connect GitHub**.
   - Optionally enter a short **Connection note** (e.g. `Frontend`) — Kettu requires at least 1 static field on `connection` channels. No URL, Token, or manual repo typing is needed here.
   - Configure **Who may ask** (`owner` / `maintainer` / `other`) and **Agent & model** as needed, then click **Save**.
3. **Pick different repositories per Bot**
   - Return to the sidebar **GitHub** page.
   - Click a Bot pill (`@plugin`, `@bug`, …), check only the orgs/repos that Bot should watch, and click **Save @handle**.
   - Each Bot's channel row immediately updates its live status and scope (`@login · owner/repo`, `all N repos`, or `paused`).
   - To pause one Bot without disconnecting it, uncheck all repos for that Bot and save — it is omitted from the server subscription until re-enabled.
4. **Triggering & replying**
   - Default events: `issues`, `issue_comment`, `pull_request`, `pull_request_review`, `pull_request_review_comment`, `check_run`, `workflow_run` (customizable in plugin Settings › **Events**).
   - Mention `@handle` in an Issue/PR comment to target a specific Bot; otherwise events route to every Bot subscribed to that repository.
   - When accepted, the GitHub App reacts with 👀 (`eyes`) and posts replies as `<app>[bot]`.

## Architecture

- **`server/`** — Lightweight Node.js 22+ container (`node:http` + `node:crypto` + `node:sqlite` + `ws`) receiving GitHub webhooks (`X-Hub-Signature-256` verification + `X-GitHub-Delivery` idempotency), compacting payloads (≤ 16 KB), buffering offline deliveries in SQLite, holding multiplexed outbound WebSockets from Kettu plugins, and posting replies/reactions as `<app>[bot]`. Accepts **both PKCS#1 and PKCS#8** GitHub App private keys natively.
- **`plugin/`** — Kettu plugin (`bots.bridge`, `network:regokokhxkvd.usw-1.sealos.app`, `system.open`) with zero secrets committed, `olderKettu` compatibility guard, untrusted-content wrapping for external authors, per-Bot repo isolation, and a sandboxed custom sidebar console (`+ detail fallback`).
- **`contracts/protocol.md`** — Shared HTTP and WebSocket protocol.
- **`.github/workflows/server-image.yml`** — Builds and publishes `ghcr.io/cuisongliu/kettu-github-relay`.

## Self-hosting on Sealos App Launchpad

1. Push to GitHub so GitHub Actions publishes `ghcr.io/cuisongliu/kettu-github-relay:latest`, or build locally from `server/Dockerfile`.
2. In **Sealos App Launchpad**, create an app:
   - Image: `ghcr.io/cuisongliu/kettu-github-relay:latest`
   - Container port: `8080` (enable **Public Access** to obtain an HTTPS domain)
   - Resources: `0.1 CPU / 256 MiB`
   - Volume: mount a 1 GiB PVC at `/data` (container entrypoint fixes ownership automatically)
   - Initial environment variables:
     - `RELAY_AUTH_TOKEN`: output of `openssl rand -hex 32`
     - `PUBLIC_URL`: your Sealos public HTTPS URL (no trailing slash)
     - *(Optional)* `OWNER_GITHUB_IDS`: comma-separated numeric GitHub user IDs if you want to restrict sign-in to specific users.
3. Open `https://<your-sealos-domain>/setup` in your browser (HTTP Basic Auth: any username such as `admin`, password = `RELAY_AUTH_TOKEN`) to create the GitHub App via Manifest flow.
4. Set `APP_SLUG`, `GITHUB_APP_ID`, `GITHUB_WEBHOOK_SECRET`, `GITHUB_APP_CLIENT_ID`, `GITHUB_APP_CLIENT_SECRET`, and the private key (`GITHUB_APP_PRIVATE_KEY_FILE=/etc/secrets/github-app.pem` recommended, or `GITHUB_APP_PRIVATE_KEY_B64` / `GITHUB_APP_PRIVATE_KEY`).
5. In the GitHub App settings:
   - Under **General › Identifying and authorizing users**, set **Redirect URI** to `https://<your-sealos-domain>/auth/callback`.
   - Under **Credentials › Client secrets**, generate a secret and copy it to `GITHUB_APP_CLIENT_SECRET`.
   - *(If only you/your org should install the App)* Transfer it to your target account/org and keep installation restricted to **Only on this account**.
6. Restart the Sealos app and verify `GET https://<your-sealos-domain>/health` reports `"appConfigured": true` and `"oauthConfigured": true`.

## Local tests

```bash
cd server && npm install && npm test
cd ../plugin && npm test
```

See [plugin/README.zh-CN.md](plugin/README.zh-CN.md) for data-flow disclosure and plugin notes.
