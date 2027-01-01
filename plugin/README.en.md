# GitHub Live Bot (Kettu Plugin)

Clean passive install, one-click GitHub OAuth sign-in, **per-Bot & per-command cross-org repository selection**, **multi-label filtering (OR / AND)**, and **single-emoji reaction replacement**, while preserving Kettu's native roles and model controls.

## Quick start

1. **Passive install**: installing never prompts for login or calls the network.
2. **Sign in once**: open the **GitHub** page in Kettu's left sidebar (or search **Open GitHub Relay Console**), click **Sign in with GitHub**, and authorize your orgs/repositories.
3. **Connect a Bot channel**: add **GitHub Live Bot** under any Bot's **Settings › External Channels** (leave default command blank to use `/<bot-handle>`).
4. **Configure per Bot in the sidebar GitHub page**:
   - **Repositories**: pick repos independently across multiple orgs for each Bot.
   - **Multiple commands & prompts**: configure commands like `/bug`, `/xa`, `/fix`, each with an optional prompt and optional per-command repo scope.
   - **Label filter**: match multiple GitHub labels with **Any (OR)** or **All (AND)** logic.
   - **Accept / Done reactions**: reacts `👀` on accept and replaces it with `👍` / `🚀` on completion so only one reaction remains; ack-only stubs (`收到`, `OK`) turn into the emoji reaction automatically.
5. **Filter CI / Issue / PR events & deduplicate bursts (plugin Settings, live)**:
   - **CI event actions (multiselect)**: applies to `check_run` and `workflow_run` and defaults to **`completed`** only to avoid progress noise.
   - **Only trigger on CI failures**: when enabled, only failed, timed-out, cancelled, or action-required completed runs trigger Bots; success and skipped results are silently skipped.
   - **Issue / PR event actions (multiselect)**: `issues` defaults to `opened` / `reopened` / `labeled` (ignoring noisy `status_changed` events); `pull_request` skips `labeled` / `edited` by default. With label filters enabled, `labeled` fires only when a matching label is newly added.
   - **Duplicate event debounce window (seconds, default `30`)**: coalesces burst metadata events on the same issue or PR (e.g. creating an issue with multiple labels, or commenting and closing), persisted in `storage` across reloads. Set `0` to disable; **new human comments are never suppressed**.
6. **Multi-directive slash commands (one-click presets & per-command roles in sidebar console)**:
   - Includes 3 one-click presets (**Full GitHub preset** / **Compact EN** / **Chinese only**), defaulting to rich GitHub commands (`/assign`, `/cc`, `/owner`, `/unassign`, `/uncc`, `/label`, `/tag`, `/kind`, `/priority`, `/area`, `/unlabel`, `/remove-label`, plus Chinese aliases and `/assign me`);
   - **Per-command allowed roles** (`owner` / `maintainer` / `other`, defaulting to `owner` / `maintainer`); combines freely with multiple Bot dispatch commands (merging prompts for the same Bot), posts a concise receipt comment, and skips waking Bots on ops-only comments.

## Data flow disclosure

- Connects **only** to `https://regokokhxkvd.usw-1.sealos.app` (`network:regokokhxkvd.usw-1.sealos.app` — normal permission); every external URL passed to `system.open` is strictly validated against `https://github.com/` (exact `/login/oauth/authorize` for OAuth) or the relay HTTPS origin.
- **Zero secrets are committed in this repository.** Multi-tenant isolation via GitHub `/user/installations`; revocable `kgr_*` session tokens are stored only as SHA-256 hashes server-side and in local Kettu `storage` (Kettu Plugin API v1 exposes `settings.secret` as read-only with no script write API for dynamic OAuth tokens).
- Never calls `api.github.com` directly, never reads local files, never runs shell commands, and never relays data through Kettu Cloud.

See the full repository guide in [../README.en.md](../README.en.md) ([中文说明](../README.md)).
