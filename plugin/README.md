# GitHub Relay Bot (Kettu Plugin)

Configure your self-hosted Sealos / Docker relay **once** in plugin settings, pick repositories when installing your GitHub App on GitHub (**Orca-style `sharedApp: true`**), and share a single live WebSocket connection across all Kettu Bots.

## Data flow disclosure

- This plugin connects **only** to the relay server origin entered in plugin settings (`network.custom`).
- It never calls `api.github.com` directly, never reads local files, never runs shell commands, and never relays data through Kettu Cloud.
- `RELAY_AUTH_TOKEN` is stored in this computer's keychain and sent only as a `Bearer` header to your relay URL.
- Replies and `eyes` reactions are posted by your relay server using your GitHub App's short-lived Installation Token (`<app>[bot]`).

## Setup (one-time)

1. Deploy `server/` on Sealos App Launchpad with `RELAY_AUTH_TOKEN` and `PUBLIC_URL`.
2. Open `<your-relay>/setup` (HTTP Basic Auth: any username e.g. `admin`, password = `RELAY_AUTH_TOKEN`) to create your GitHub App, choose org/public, and install it on the repositories you want to watch.
3. In this plugin's settings, enter **Relay Server URL** and **Relay auth token** **once**.
4. Under any Bot's **Settings › Entries**, toggle **GitHub** on (optionally filter by `scope` repo) — no repeated URL/Token entry needed.
