# GitHub Relay Bot (Kettu Plugin)

Orca-style GitHub App relay: **zero manual URL or Token entry**. Click **Sign in with GitHub** once in the console, pick your repositories on GitHub, and share one live connection across all Kettu Bots.

## Data flow disclosure

- Connects **only** to `https://stgxuaxuewyn.sealosbja.site` (`network:stgxuaxuewyn.sealosbja.site` — normal permission, downgraded from `network.custom`).
- **Zero secrets are committed in this repository.** The server validates GitHub OAuth users against `OWNER_GITHUB_IDS` and issues a revocable opaque session token (`kgr_*`) stored only as a SHA-256 hash server-side and in local Kettu `storage` client-side.
- Never calls `api.github.com` directly, never reads local files, never runs shell commands, and never relays data through Kettu Cloud.
