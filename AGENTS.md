# AGENTS.md — kettu-github-relay 研发规范

本仓库包含 **GitHub 实时助手（`GitHub Live Bot`）** 的三部分：
- `plugin/`：Kettu Bot 渠道插件（Agent Plugins 标准，`plugin.json` + `sh.kettu/main.js` + `sh.kettu/ui/index.html`），默认简体中文。
- `server/`：Sealos Node.js 22+ 中转服务（`node:sqlite` + WebSocket），线上域名 `https://regokokhxkvd.usw-1.sealos.app`。
- `contracts/` 与 `scripts/release.sh`：协议约定与统一升版脚本。

## 1. 防碎片化与变更闭环（强制）

1. **批量合并**：小文案、日志级别、文档微调尽量并入同一 PR / 同一版本一起发布，避免连续发布零碎的 `0.8.x` 版本。
2. **每次功能 / 修复 PR 必须同时包含**：
   - **单测**：对应 `plugin/test/plugin.test.mjs` 或 `server/test/server.test.mjs` 回归用例。
   - **双语 CHANGELOG**：同步更新 [plugin/CHANGELOG.md](plugin/CHANGELOG.md)（简体中文默认）与 [plugin/CHANGELOG.en.md](plugin/CHANGELOG.en.md)；未发版阶段先记入顶部 `## Unreleased` 段落，发版时由 `scripts/release.sh` 统一落定版本号与日期。
   - **说明文档同步**：新增设置项、改交互文案或改默认行为时，同步更新 [plugin/README.md](plugin/README.md) 与 [plugin/README.en.md](plugin/README.en.md)（插件说明页保持精简直入「快速上手」，**不放 `git clone` 或冗长安装段落**）。
   - **PR 规范**：先开隔离分支提 PR，禁止直推 `main` 或强推；正文含 `## 测试验证` 与 `Refs #1`（未最终验收前不写 `Closes/Fixes/Resolves`）。

## 2. 跨重载 / 升级持久化规范（强制）

任何影响**用户体验、连接态、在途消息或配置**的运行时状态，**严禁只放在内存 `Map` / 变量中**。新增或改动状态时必须逐项核对：

- **已持久化 `storage` 键清单**：
  - `oauth_session`：GitHub OAuth 登录态（`kgr_*` Token 与用户 ID）。
  - `known_connections`：已启用 Bot 连接元数据（用于升级/重载后无感恢复）。
  - `bot_repos` / `bot_triggers` / `bot_command_rules` / `bot_label_filters` / `bot_event_settings` / `bot_require_trigger`：按 Bot 维度的仓库、多指令（含动作类型 `assign`/`unassign`/`label`/`unlabel` 与每指令独立角色）、提示词、多标签筛选（或/且）、事件与防抖设置（`events`/`ciActions`/`ciFailuresOnly`/`issueActions`/`prActions`/`eventDedupSeconds`）及触发策略。
  - `accepted_reaction` / `done_reaction`：控制台全局接单/完成表情。
  - `delivery_meta`：最近路由的投递元数据（上限 200 条，供跨重载完成在途回复；被主动过滤的事件不落盘）。
  - `event_dedup_state`：同单据短窗防抖时间戳（上限 200 条，过期自动淘汰；跨重载防止重复触发）。
  - `issue_ops_config`：旧版快捷写指令兼容键（仅在无显式 Bot 写动作规则且该键已落盘时作为回退读取）。
- **新增状态 3 件套**：
  1. 明确 `storage` 键名、数据结构、条数上限与失效清理策略；
  2. 接入 `ensureRestored()`（或在对应事件入口按需懒加载），确保不重启 Bot 开关也能无感恢复；
  3. 编写模拟重载单测：使用全新的 `loadPlugin` 实例且**不触发 `botChannel.start`**，断言状态/连接/在途回复均正常恢复。
- **纯安装零打扰红线**：`oauth_session` 为空或 `known_connections` 为空时，脚本加载**不得发起任何联网请求**。
- **停用防复活**：当次生命周期内手动 `botChannel.stop` 记入 `stoppedInThisRun`，防止刷新控制台时误复活；跨重载则以 `bots.list({ channel, connection })` 为准，清理已被停用或删除的连接。

## 3. 插件设计与宿主约束

- **最小权限**：未经 Owner 明确拍板，禁止新增权限（尤其 `background` 等 `caution` / `high` 权限）。
- **命名区分**：
  - `botChannels[0].title` 保持 `GitHub 实时助手` / `GitHub Live Bot`（避免与 Kettu 官方内置 GitHub 渠道撞名）；
  - `slots[0].title`（左侧栏入口）保持简短 `GitHub`；
  - `identity.label` 保持 `@<login>`（0 仓暂停时追加 `· 已暂停` / `paused`），仓库计数放在 `detail`（如 `43 仓`）。
- **事件过滤与日志**：
  - `events`、`ciActions`（默认 `["completed"]`）、`ciFailuresOnly`（默认 `false`）、`issueActions`、`prActions`、`eventDedupSeconds`（默认 `30`）均按 Bot 维度独立配置并持久化于 `bot_event_settings`，修改后实时生效并通过 `hello.bots[i].events` 同步中转服务；
  - 被主动过滤的 `check_run` / `workflow_run` 打 `info: Skipped <event>.<action> <target> (<reason>)`（无 PR/Issue 编号时不拼 `#0`），禁止打误导性的 `warn`。
- **表情回复**：`doneReaction` 仅在 `!status || status === 'done'` 时触发，并通过 `replaceReaction` 仅替换本 App 自己贴的接单表情（绝不删人类或其他 Bot 的表情）。
- **安全红线**：仓库内严禁写入任何 Token、Client Secret、Webhook Secret 或私钥；GitHub 用户内容必须包裹在 `<github-untrusted-content>` 内，专属提示词置于其外。

## 4. 验证、发版与市场门禁

- **提交前必跑**：
  - `node -e "JSON.parse(require('fs').readFileSync('plugin/plugin.json', 'utf8'))"`
  - `node --check plugin/sh.kettu/main.js`
  - `npm --prefix plugin test`（修改 `server/` 时同时跑 `npm --prefix server test`）
- **统一发版流程**：
  1. 确认所有待发变更与双语 `CHANGELOG` 已就绪（或传入完整中英文说明）；
  2. 执行 `./scripts/release.sh <version> "<中文说明>" "<EN note>"` 更新 `plugin.json`、`main.js`、`CHANGELOG.md`、`CHANGELOG.en.md`；
  3. 走 PR 合并至 `main` 后打 annotated tag `v<version>` 并推送，等待 `Plugin Release Package` CI 上传 `.zip` 与 `SHA256SUMS.txt`；
  4. `server/` 改动合并 `main` 后由 `Build Sealos Relay Image` CI 自动构建并滚动部署美西 StatefulSet，变更后需探活 `GET`/`HEAD` `/` 与 `/health`。
- **市场发布门禁**：未经 Owner 明确指令，**绝不调用 `marketplace_publish`**；若版本处于 `held for review`，如实汇报进度并等待审核，不盲目重复提交。
