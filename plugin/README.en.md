# GitHub Live Bot (Kettu Plugin)

Clean passive install, one-click GitHub OAuth sign-in, **per-Bot & per-command cross-org repository selection**, **multi-label filtering (OR / AND)**, and **single-emoji reaction replacement**, while preserving Kettu's native roles and model controls.

## Quick start

1. **Passive install**: installing never prompts for login or calls the network.
2. **Sign in once**: open the **GitHub** page in Kettu's left sidebar (or search **Open GitHub Relay Console**), click **Sign in with GitHub**, and authorize your orgs/repositories.
3. **Connect a Bot channel**: add **GitHub Live Bot** under any Bot's **Settings › External Channels** (leave default command blank to use `/<bot-handle>`).
4. **Configure everything per Bot in the sidebar GitHub page** (plugin Settings stays completely empty):
   - **Repositories**: pick repos independently across multiple orgs for each Bot.
   - **Commands, quick-insert presets & per-command roles**: configure rules like `/bug`, `/xa`, `/fix` with optional prompts, repo scope, allowed roles (`owner` / `maintainer` / `other`), and action binding (`Trigger` / `Assign` / `Unassign` / `Label` / `Unlabel`, with optional **labelPrefix** such as `kind/` that avoids double-prefixing). One-click buttons (**Full GitHub set** / **Compact EN** / **Chinese only** / **Prow prefixes**) insert editable rows directly into the Bot's command list rather than running as hidden built-ins. Supports multi-directive comments and `/assign me`; ops-only comments do not wake Bots.
   - **Label filter**: match multiple GitHub labels with **Any (OR)** or **All (AND)** logic; with label filters enabled, `labeled` fires only when a matching label is newly added.
   - **Events & debounce (collapsible per Bot, live)**: configure subscribed events (7 types), CI actions (defaults to `completed`), **Failures only**, Issue / PR actions (skipping `status_changed` noise), and **Duplicate debounce (seconds, default `30`, `0` to disable; new human comments are never suppressed)**.
   - **Accept / Done reactions**: reacts `👀` on accept and replaces it with `👍` / `🚀` on completion so only one reaction remains; ack-only stubs (`收到`, `OK`) turn into the emoji reaction automatically.

## Data flow disclosure

- Connects **only** to `https://regokokhxkvd.usw-1.sealos.app` (`network:regokokhxkvd.usw-1.sealos.app` — normal permission); every external URL passed to `system.open` is strictly validated against `https://github.com/` (exact `/login/oauth/authorize` for OAuth) or the relay HTTPS origin.
- **Zero secrets are committed in this repository.** Multi-tenant isolation via GitHub `/user/installations`; revocable `kgr_*` session tokens are stored only as SHA-256 hashes server-side and in local Kettu `storage` (Kettu Plugin API v1 exposes `settings.secret` as read-only with no script write API for dynamic OAuth tokens).
- Never calls `api.github.com` directly, never reads local files, never runs shell commands, and never relays data through Kettu Cloud.

See the full repository guide in [../README.en.md](../README.en.md) ([中文说明](../README.md)).
