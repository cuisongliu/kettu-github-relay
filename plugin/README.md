# GitHub Relay Bot (Kettu Plugin)

Orca-style GitHub App relay: **zero manual URL or Token entry**. Click **Sign in with GitHub** once in the console, pick your repositories on GitHub, and share one live connection across all Kettu Bots.

## Data flow disclosure

- Connects **only** to `https://stgxuaxuewyn.sealosbja.site` (`network:stgxuaxuewyn.sealosbja.site` — normal permission, downgraded from `network.custom`).
- **Zero secrets are committed in this repository.** Any GitHub user may sign in; the server isolates `/v1/state`, WebSocket deliveries, and replies strictly to repositories returned by GitHub's `/user/installations` for that user. Revocable `kgr_*` session tokens are stored only as SHA-256 hashes server-side and in local Kettu `storage`.
- Never calls `api.github.com` directly, never reads local files, never runs shell commands, and never relays data through Kettu Cloud.
