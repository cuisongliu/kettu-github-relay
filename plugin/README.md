# GitHub Relay Bot (Kettu Plugin)

Clean install, Orca-style GitHub OAuth sign-in, **per-Bot independent repository selection**, and native Kettu role & model controls.

## Install (no clone needed)

1. Download **`github-relay-bot.zip`** from the [latest GitHub Release](https://github.com/cuisongliu/kettu-github-relay/releases/latest/download/github-relay-bot.zip).
2. In Kettu, open **Marketplace › Add › From a folder or file…** and pick the `.zip` file.
3. Review permissions (`bots.bridge`, `network:regokokhxkvd.usw-1.sealos.app`, `system.open`) and click **Install**.

*(You can also ask a Kettu Agent to install directly from `https://github.com/cuisongliu/kettu-github-relay/tree/main/plugin`.)*

## Quick start

1. Installing does **not** prompt for login or call the network.
2. Open the **GitHub** page in Kettu's left sidebar (or search **Open GitHub Relay Console**) and click **Sign in with GitHub** once.
3. Add GitHub under any Bot's **Settings › External Channels › + Connect GitHub** (keeps **Who may ask** and **Agent & model**).
4. Switch between Bots in the sidebar **GitHub** page to select different repositories for each Bot. Each channel row displays its own live connection status and active repo scope.

## Data flow disclosure

- Connects **only** to `https://regokokhxkvd.usw-1.sealos.app` (`network:regokokhxkvd.usw-1.sealos.app` — normal permission).
- **Zero secrets are committed in this repository.** Any GitHub user may sign in; the server isolates `/v1/state`, WebSocket deliveries, and replies strictly to repositories returned by GitHub's `/user/installations` for that user. Revocable `kgr_*` session tokens are stored only as SHA-256 hashes server-side and in local Kettu `storage`.
- Never calls `api.github.com` directly, never reads local files, never runs shell commands, and never relays data through Kettu Cloud.

See the full repository guide in [../README.md](../README.md) ([中文说明](../README.zh-CN.md)).
