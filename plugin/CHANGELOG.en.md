# Changelog

## Unreleased

- **Per-rule `other` username allowlist (`allowedUsers`)**: checking `other` reveals an optional inline GitHub login allowlist (e.g. `alice, bob`, strips `@`, case-insensitive, empty = any `other` user) enforced on both trigger rules and write-action directives.
- **Removed obsolete `settings.get` calls**: dropped the 6 unused `settings.get` reads and `settings.changed` listener from `main.js` (all settings now live in per-Bot `storage`), eliminating noisy `Host call "settings.get" failed` error logs on reload.

- **Prow-style label prefix (`labelPrefix`, zero server changes)**: `label` and `unlabel` rules now support an optional `labelPrefix` (normalizes trailing `/` and skips double-prefixing, e.g. `/kind bug` → `kind/bug`, `/kind kind/bug` → `kind/bug`). Added a **Prow prefixes** quick-insert preset (`kind/`, `priority/`, `area/` add/remove rules) that coexists cleanly with unprefixed `/label` rules.

- **Fixed "Commands only" checkbox failing to save**: `btnSaveTrig` reset `reqTriggerDraft = null` before reading it, forcing `requireTrigger: false` on every save. Now captures `nextReqTrigger` first, with a regression test.
- **Moved all 6 event & debounce settings per Bot (plugin Settings is now empty)**: removed `events`, `ciActions`, `ciFailuresOnly`, `issueActions`, `prActions`, and `eventDedupSeconds` from `plugin.json` and added a collapsible **Events & debounce** panel inside each Bot card, persisted in `storage` (`bot_event_settings`, restored across reloads) and synced live per Bot via `hello.bots[i].events`.
- **Unified write commands as quick-insert templates (removed standalone card & built-in interception)**: removed the separate bottom slash-commands card; added one-click preset buttons (**Full GitHub set** / **Compact EN** / **Chinese only**) directly inside each Bot's command list. Every rule supports action binding (`Trigger` / `Assign` / `Unassign` / `Label` / `Unlabel`), per-rule repo scope, and independent allowed roles (`owner` / `maintainer` / `other`). No hidden built-in interception when unconfigured.
- **Removed top global "Default: commands only" checkbox**: keeps the top bar focused on accept/done reactions.

- **Sidebar console UI for slash commands with one-click presets & per-command roles**:
  - Moved the 5 raw Settings fields (`issueOpsAllowedRoles` / `*Commands`) into the sidebar **GitHub** console card (**Slash commands & role permissions**), persisted in `storage` (`issue_ops_config`, auto-migrating legacy flat configs).
  - Added 3 one-click presets (**Full GitHub preset** / **Compact EN** / **Chinese only**), rich defaults (`/assign`, `/cc`, `/owner`, `/unassign`, `/uncc`, `/label`, `/tag`, `/kind`, `/priority`, `/area`, `/unlabel`, `/remove-label`, plus Chinese aliases), and `/assign me` shorthand.
  - Each command now configures its own allowed roles (`owner` / `maintainer` / `other`) independently.
- **Assign / unassign / label / unlabel & multi-directive comments (zero new permissions)**:
  - Added `addAppAssignees` / `removeAppAssignees` / `addAppLabels` / `removeAppLabels` (idempotent on label `404`) and repo-scoped `issue_ops` WebSocket handling on the relay; `protocol.mjs` now includes `assignee` on `assigned`/`unassigned` and `removedLabel` on `unlabeled`.
  - Plugin parses configurable assign/unassign/label/unlabel slash commands (defaults to `/assign`, `/unassign`, `/label`, `/unlabel`; supports multiple comma-separated aliases including Unicode commands via `assignCommands` / `unassignCommands` / `labelCommands` / `unlabelCommands`, quoted spaced labels, and comma/space lists) across single or multiple lines while ignoring code blocks and URLs. Allowed roles come from **`issueOpsAllowedRoles`** (default `["owner", "maintainer"]`, live effect), posts a concise receipt comment, and skips waking Bots on ops-only comments.
  - One comment can now trigger multiple Bots and merge prompts from multiple matched rules on the same Bot.
- **Eliminate duplicate Bot replies on issue/PR bursts (3-layer dedup, zero new permissions)**:
  - Added `issueActions` (default `opened` / `reopened` / `labeled`, dropping `status_changed` noise) and `prActions` (default `opened` / `reopened` / `ready_for_review` / `synchronize` / `closed`) multiselect settings, logging skipped events cleanly at `info` level.
  - Added configurable **`eventDedupSeconds`** (default `30s`, range `0–300`, live effect) backed by persisted `event_dedup_state` (capped at 200 entries across reloads); burst metadata events on the same issue/PR fire only once while new human comments (`issue_comment`) are never suppressed.
  - Relay `protocol.mjs` now includes `addedLabel` on `labeled` events so label filters trigger only when a matching label is newly added.

## 0.8.12 - 2027-01-01

- **Security URL validation hardening (review fix)**: Strictly restricts `data.authorizeUrl` in `beginOAuthLogin()` to `https://github.com/login/oauth/authorize` (pure-JS validator rejecting `http:`, userinfo, custom ports, backslashes, `..`, and forged suffixes — safe without the `URL` global in Kettu's sandbox); tightens `openUrl` to `https://github.com/` or the relay HTTPS origin only.
- **Cross-reload in-flight reply persistence**: Persists `delivery_meta` (capped at 200 routed entries; filtered CI events excluded) so replies started before a plugin upgrade/reload still deliver to GitHub afterward.
- **Docs & disclosure update**: Documented the URL allowlist and Kettu Plugin API v1's read-only `settings.secret` limitation in both READMEs (added repository `AGENTS.md`).

## 0.8.11 - 2027-01-01

- Changed intentionally filtered CI event logs to info level with explicit reasons (dropping #0 suffix and reporting ack.reason to relay); documented CI event actions and failures-only filter settings in both plugin READMEs.

## 0.8.10 - 2027-01-01

- Added CI event actions multiselect (defaults to completed only) and failures-only filter setting for check_run / workflow_run, taking effect live without reloading.

## 0.8.9 - 2027-01-01

- Show @<github-login> in Bot channel identity label (with paused suffix when 0 repos are selected) so Kettu's connected header reads naturally while keeping compact repo counts in detail.

## 0.8.8 - 2027-01-01

- Seamless reload/upgrade recovery with zero new permissions: persists known_connections, auto-restores active Bots verified via bots.list, reconnects the WebSocket on reload/console open/reply, prunes disabled connections, and avoids resurrecting connections stopped in the current session.

## 0.8.7 - 2027-01-01

- **Per-Bot multi-label filter (OR / AND)**: Added a label filter bar inside the sidebar **GitHub** console so each Bot can filter by multiple GitHub labels in either **Any (OR)** or **All (AND)** mode.
- **Distinct Bot channel title**: Renamed `botChannels[0].title` to **GitHub Live Bot** (`GitHub 实时助手`) so it no longer collides with Kettu's built-in GitHub channel; the sidebar entry stays concise **GitHub**.
- **Streamlined plugin README**: Removed the redundant Install section from `plugin/README.md` and `plugin/README.en.md`, jumping straight into Quick Start with label filter and single-reaction guidance.
- **5 QA fixes**: Added `HEAD` support for `/`, `/index.html`, and `/health` on the relay; guarded `doneReaction` so `status: 'running'` updates cannot prematurely replace the accepted reaction; guarded `delivery.labels` with `Array.isArray`; reset label drafts on refresh/sign-out; and cleared rule/label drafts on save so normalized values appear immediately.

## 0.8.6 - 2027-01-01

- **Marketplace release docs**: Prioritized one-click Kettu Marketplace install (`@cuisongliu/github-relay-bot`) and removed all `git clone` install instructions.

## 0.8.5 - 2027-01-01

- **Replace accepted reaction on completion**: When adding the configured done reaction (e.g. `+1`), the relay server now removes this GitHub App bot's own previous accepted reaction (e.g. `eyes`) so only a single reaction remains.

## 0.8.4 - 2027-01-01

- **Configurable accepted/done emoji reactions (server + plugin)**: Added `ALLOWED_REACTIONS` and `addAppReaction` on the relay server; added **On accept** (default `👀`) and **On done** (default `None`) selectors inside the sidebar console, suppressing ack-only text stubs (`收到`, `OK`, `Received`) when a done reaction is selected.
- **Per-command repository scope picker**: Each dispatch command rule now supports an optional `repos` array via an inline collapsible org-grouped picker (`All repos ▾`), scoping matches per repo.
- **Simplified plain-Chinese UI & layout polish**: Removed the unused modal `note` field; shortened channel badges to `43 仓` / `43 repos` / `paused`; changed `connection.noun` to `GitHub Live Bot` to distinguish from the official plugin; aligned desktop rule rows, turned narrow-screen rows into clean mini-cards, and widened the deliveries table.

## 0.8.3 - 2027-01-01

- **Moved global default switch into console**: Removed `requireTrigger` from plugin Settings and placed it inside the sidebar **GitHub** console card (`default_require_trigger`).
- **Fixed host channel row overlap**: Shortened `identity.label` and status detail to compact repo counts (`43`, `2`, `已暂停`/`paused`) so Kettu's channel picker row never overlaps the `GitHub` label.
- **Fixed modal default command hint**: Removed literal `{{handle}}` from `connection.fields[0].description` and renamed the field to **Default dispatch command (optional)**.

## 0.8.2 - 2027-01-01

- **Inline multi-command dispatch rules & optional prompts**: Added a multi-row editor inside the sidebar **GitHub** console so each Bot can define multiple commands (e.g. `/bug`, `/xa`, `/fix`), each with its own **optional prompt** (leave empty to pass the GitHub message through as-is), plus a per-Bot **Only trigger on these commands** toggle, Save, and Reset controls. Matched prompts are prepended outside `<github-untrusted-content>`.
- **Per-Bot mixed routing**: On the same repository, Bots can independently choose strict command-only vs. permissive routing (e.g. `/bug` routes only to the bug Bot, `/xa` only to the requirements Bot, and plain comments only to permissive Bots).
- **Clearer wording**: Standardized UI copy to **Dispatch command** / **指派指令** with `/bug` and `/xa` examples.

## 0.8.1 - 2027-01-01

- **New GitHub cat-ear live Bot icon**: Replaced `plugin/assets/icon.png` with a crisp `512×512` rounded PNG (GitHub dark palette, cat-ear visor bot, emerald eyes and live badge) and refreshed `plugin/.kettu/screenshots/overview.png`.
- **Upgraded built-in `ViewIcon` glyphs**: Switched `globe` to `pull-request` across `plugin.json` (sidebar page, views, command action) and `main.js` fallback detail view.
- **Default Chinese plugin docs**: Switched `plugin/README.md` and `plugin/CHANGELOG.md` to Simplified Chinese default (English moved to `README.en.md` and `CHANGELOG.en.md`), wrapped the install snippet to prevent horizontal overflow on Marketplace listing cards, and updated `scripts/release.sh` and `plugin-release.yml`.

## 0.8.0 - 2027-01-01

- **Per-Bot configurable trigger command**: Added optional `trigger` field to the Bot channel modal (e.g. `/bug`, `/kettu bug`, `!fix`; defaults to `/{{handle}}`) and updated `howToAsk` to `/{{handle}} <task>`, avoiding accidental `@user` pings on GitHub. Active triggers display in channel status rows and sidebar Bot pills.
- **Require trigger command switch (`requireTrigger`)**: Added boolean setting in plugin Settings to drop deliveries without a matching command (ignores code blocks and URL paths).
- **Server parser upgrade**: `server/src/protocol.mjs` now extracts `/kettu <handle>`, `/<handle>`, and `!<handle>` instead of `@handle`.
- **Renamed plugin**: Updated localized display name to **GitHub Live Bot** / **GitHub 实时助手** and refreshed `overview.png` accordingly.

## 0.7.6 - 2027-01-01

- Re-publish to restore the Marketplace overview screenshot (overview.png).

## 0.7.5 - 2027-01-01

- Added localized `locales["zh-CN"].about` and `locales["en"].about` full descriptions to `plugin/plugin.json` per Kettu Marketplace metadata specification (not published to Marketplace).

## 0.7.4 - 2027-01-01

- Upgraded the `events` setting from a plain comma-separated string to a **`multiselect` picker** listing all 7 supported webhook events (`issues`, `issue_comment`, `pull_request`, `pull_request_review`, `pull_request_review_comment`, `check_run`, `workflow_run`) with live WS re-sync on `settings.changed`.
- Added a custom scene preview screenshot (`plugin/.kettu/screenshots/overview.png`) and `.kettu/listing.json` with localized examples, replacing Kettu's generic placeholder card.

## 0.7.3 - 2027-01-01

- Defaulted repository `README.md` to Simplified Chinese (moved English to `README.en.md`), and defaulted console UI & missing-locale fallback to `zh-CN`.
- Put direct GitHub URL install for Kettu Agent first in installation docs, alongside the latest Release `.zip` download link.
- Enhanced `plugin-release.yml` so manual `workflow_dispatch` with a `version` input automatically updates `plugin.json`, `main.js` header, and bilingual changelogs, tags `v<version>`, and publishes Chinese Release notes by default; added `scripts/release.sh`.

## 0.7.2 - 2027-01-01

- Switched relay endpoint and network permission to the US-West Sealos deployment (`https://regokokhxkvd.usw-1.sealos.app`) for reliable GitHub webhook delivery.

## 0.7.1 - 2027-01-01

- Recognized the signed-in GitHub OAuth account (`delivery.authorId === auth.githubId`) as `owner` automatically on multi-tenant relays where `OWNER_GITHUB_IDS` is unset, preventing owner messages from being treated as `maintainer` or dropped on older hosts.
- Added non-secret structured diagnostic logging for inbound deliveries, `bots.inbound` outcomes, and outbound `eyes` / comment replies.

## 0.7.0 - 2027-01-01

- Replaced the modal's manual `repos` text field with an optional `note` label (`Connection note`), since Kettu requires at least 1 static field on `connection` channels and does not support dynamic multi-select dropdowns inside the modal.
- Cross-org repository selection is now 100% unified in the sidebar **GitHub** page per Bot, and any optional `note` appears in the Bot pill and channel status row.

## 0.6.1 - 2027-01-01

- Fixed Search action `open-console`: calls `ui.openView('status')` (which opens the `sidebar.page` directly) instead of returning `open.view`, which Kettu reserves for `pane` views.

## 0.6.0 - 2027-01-01

- **Clean plugin install (Plan A)**: Removed `page: true` from `status` so installing the plugin shows no login/status clutter on the plugin page. Moved the console to a sidebar page (`slots: sidebar.page`) plus a searchable command palette action (`open-console`).
- **Per-Bot independent repository selection**: Replaced the single global `selected_repos` setting with `bot_repos[connectionId]`. Users can switch between connected Bots in the console and select different repositories for each Bot (or pause a Bot with 0 repos, which omits it from WS `hello.bots`).
- **Clearer per-Bot channel status**: Updated `bots.channelStatus` and `identity.label` to reflect each Bot's active repository scope live in Kettu's External Channels list.
- Added full bilingual usage guides in root `README.md` / `README.zh-CN.md` and `plugin/README*.md`.

## 0.5.0 - 2027-01-01

- **Restored Kettu native "Who may ask" roles and "Agent & model" override controls** by using per-Bot `connection` mode with zero URL/Token fields (only an optional `repos` override that defaults to the console selection).
- All Bots continue sharing the single GitHub OAuth session and outbound WebSocket.

## 0.4.0 - 2027-01-01

- Added **org-grouped repository selector**: clearly lists every authorized organization and repository after sign-in with search, per-org select-all/clear, individual checkboxes, and **Watch all**.
- Persists selected repos locally, immediately re-syncs WS `hello` subscriptions, and enforces local inbound filtering for unselected repos.
- Updated `status-detail` fallback to display org counts and active listening scope.

## 0.3.1 - 2027-01-01

- Fixed OAuth login button staying disabled for 3 minutes when authorization failed or was closed; added **Retry GitHub sign-in** and **Cancel** actions.

## 0.3.0 - 2026-12-31

- Added **GitHub OAuth one-click sign-in** (Orca-style, zero manual URL/Token entry). Server verifies `OWNER_GITHUB_IDS` allowlist, issues revocable `kgr_*` session tokens stored as SHA-256 hashes, and supports immediate `/v1/auth/logout` revocation.
- Downgraded network permission from high-risk `network.custom` to normal `network:stgxuaxuewyn.sealosbja.site` (public domain only; zero secrets in repo).
- Updated custom console and `status-detail` fallback with **Sign in with GitHub**, waiting state, **Install / Manage Repos**, and **Sign out** actions.

## 0.2.0 - 2026-12-31

- Switched `botChannels` to `sharedApp: true` (one shared WebSocket across all Bots).

## 0.1.0 - 2026-12-31

- Initial release with Sealos / Docker Node.js relay server (`server/`).
