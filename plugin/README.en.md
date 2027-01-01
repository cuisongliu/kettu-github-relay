# GitHub Live Bot (Kettu Plugin)

Clean install, Orca-style GitHub OAuth sign-in, **per-Bot independent repository selection**, and native Kettu role & model controls.

## Install

1. **From Kettu Marketplace (recommended)**: search for **GitHub Live Bot** (`@cuisongliu/github-relay-bot`) and click **Install**.
2. **Or send the GitHub link to a Kettu Agent**:
   ```text
   Install the latest GitHub Live Bot plugin:
   https://github.com/cuisongliu/kettu-github-relay/tree/main/plugin
   ```
3. **Or download the `.zip`**: grab **`github-relay-bot.zip`** from the [latest GitHub Release](https://github.com/cuisongliu/kettu-github-relay/releases/latest/download/github-relay-bot.zip) and import via **Marketplace › Add › From a folder or file…**.

## Quick start

1. Installing does **not** prompt for login or call the network.
2. Open the **GitHub** page in Kettu's left sidebar (or search **Open GitHub Relay Console**) and click **Sign in with GitHub** once.
3. Add GitHub under any Bot's **Settings › External Channels › + Connect GitHub** (optional **dispatch command**, e.g. `/bug`, `/xa`, `!fix`; empty defaults to `/<handle>`).
4. Switch between Bots in the sidebar **GitHub** page to configure **multiple dispatch commands** per Bot (e.g. `/bug`, `/xa`), each with its own **optional prompt** (leave blank to pass through as-is), toggle **Only trigger on these commands** independently per Bot, and select repositories across orgs.

## Data flow disclosure

- Connects **only** to `https://regokokhxkvd.usw-1.sealos.app` (`network:regokokhxkvd.usw-1.sealos.app` — normal permission).
- **Zero secrets are committed in this repository.** Any GitHub user may sign in; the server isolates `/v1/state`, WebSocket deliveries, and replies strictly to repositories returned by GitHub's `/user/installations` for that user. Revocable `kgr_*` session tokens are stored only as SHA-256 hashes server-side and in local Kettu `storage`.
- Never calls `api.github.com` directly, never reads local files, never runs shell commands, and never relays data through Kettu Cloud.

See the full repository guide in [../README.en.md](../README.en.md) ([中文说明](../README.md)).
