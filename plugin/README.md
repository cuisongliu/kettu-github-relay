# GitHub Relay Bot (Kettu Plugin)

Connects Kettu Bots to GitHub Issues, Pull Requests, reviews, and CI workflow events in real time through **your own self-hosted Cloudflare Worker + GitHub App**.

## Data flow disclosure

- This plugin connects **only** to the Cloudflare Worker origin you enter in its settings or Bot connection (`network.custom`).
- It never calls `api.github.com` directly, never reads local files, never runs shell commands, and never relays data through Kettu Cloud.
- Your `RELAY_AUTH_TOKEN` is stored in this computer's keychain and sent only as a `Bearer` header to your Worker URL.
- Replies and `eyes` reactions are posted by your Worker using your GitHub App's short-lived Installation Token (`<app>[bot]`), avoiding personal account replies and hidden loop markers.

## Setup

1. Deploy `worker/` from `cuisongliu/kettu-github-relay` to Cloudflare Workers and configure `RELAY_AUTH_TOKEN`.
2. Open `<your-worker>/setup` in a browser to create your GitHub App in one click via the Manifest flow, convert the private key to PKCS#8 with `scripts/convert-pem.sh`, and upload secrets with `wrangler secret put`.
3. Optionally enter **Relay Worker URL** and **Relay auth token** in this plugin's settings to activate the status console immediately.
4. Open a Bot's **Settings › Entries › Add external channel › GitHub (Relay)** and enter your Worker URL and `RELAY_AUTH_TOKEN`.
