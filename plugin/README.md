# GitHub Relay Bot (Kettu Plugin)

Connects Kettu Bots to GitHub Issues, Pull Requests, reviews, and CI workflow events in real time through **your own self-hosted Sealos / Docker Node.js relay + GitHub App**.

## Data flow disclosure

- This plugin connects **only** to the relay server origin you enter in its settings or Bot connection (`network.custom`).
- It never calls `api.github.com` directly, never reads local files, never runs shell commands, and never relays data through Kettu Cloud.
- Your `RELAY_AUTH_TOKEN` is stored in this computer's keychain and sent only as a `Bearer` header to your relay URL.
- Replies and `eyes` reactions are posted by your relay server using your GitHub App's short-lived Installation Token (`<app>[bot]`), avoiding personal account replies and hidden loop markers.

## Setup

1. Deploy `server/` from `cuisongliu/kettu-github-relay` on Sealos App Launchpad (or any Docker host) with `RELAY_AUTH_TOKEN` and a public HTTPS domain.
2. Open `<your-relay>/setup` in a browser to create your GitHub App in one click via the Manifest flow, then copy `APP_SLUG`, `GITHUB_APP_ID`, `GITHUB_WEBHOOK_SECRET`, and `GITHUB_APP_PRIVATE_KEY` (raw PKCS#1 or PKCS#8 PEM works directly) into your container env vars and restart.
3. Optionally enter **Relay Server URL** and **Relay auth token** in this plugin's settings to activate the status console immediately.
4. Open a Bot's **Settings › Entries › Add external channel › GitHub (Relay)** and enter your relay URL and `RELAY_AUTH_TOKEN`.
