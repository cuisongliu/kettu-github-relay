# 更新日志

## Unreleased

- **支持按指令限制 `other` 角色用户名白名单（`allowedUsers`）**：勾选 `other` 后，行内弹出可选输入框（如 `alice, bob`，自动去掉 `@`、忽略大小写、留空则不限），同时作用于普通触发指令与加标签/指派写操作规则。
- **清理残留 `settings.get` 调用日志**：移除 `main.js` 中 6 处已废弃的 `settings.get` 读取与 `settings.changed` 监听（设置已全量迁入按 Bot 的 `storage`），彻底消除重载时的 `Host call "settings.get" failed` 报错日志。

- **支持 Prow 风格标签前缀（`labelPrefix`，零服务端变更）**：加/去标签规则新增可选 `labelPrefix` 字段（自动补全末尾 `/` 并防重，如 `/kind bug` → `kind/bug`、`/kind kind/bug` 不重复拼接）；一键写入新增 **「Prow 标签规范」** 模板（`kind/`、`priority/`、`area/` 加/去标签规则），与无前缀 `/label` / `/tag` / `/标签` 并存互不覆盖。

- **修复「只在写了指令时触发」无法保存 Bug**：`btnSaveTrig` 在读取 `reqTriggerDraft` 前误将其清空为 `null`，导致始终保存为 `false`；现已改为先捕获 `nextReqTrigger` 再清空草稿并补齐回归单测。
- **全部事件与防抖设置下沉至每个 Bot（插件设置页彻底清空）**：移除 `plugin.json` 中最后 6 项全局设置（`events` / `ciActions` / `ciFailuresOnly` / `issueActions` / `prActions` / `eventDedupSeconds`），在每个 Bot 卡片内新增折叠式 **「事件与防抖」** 面板，独立持久化至 `storage`（`bot_event_settings`，跨重载自动恢复）并按 Bot 通过 `hello.bots[i].events` 实时同步中转服务。
- **写指令改为一键写入上方 Bot 指令列表（取消内置与独立卡片）**：移除底部独立的「快捷写指令与角色权限」卡片，改为在每个 Bot 的「指令」框内提供一键写入模板（`GitHub 常用全套` / `精简英文` / `仅中文快捷`），直接作为可编辑规则插入当前 Bot 列表；每条规则支持动作类型（`普通触发` / `指派` / `取消指派` / `加标签` / `去标签`）、限定仓库与独立角色勾选（`owner` / `maintainer` / `other`），未配置时不再内置拦截评论。
- **移除顶部「默认只在写了指令时触发」全局勾选框**：状态栏底部仅保留接单/完成表情下拉，减少心智负担。

- **快捷写指令与每指令独立角色迁入侧栏控制台（含一键预设）**：
  - 移除插件「设置」页中的 5 个裸输入框（`issueOpsAllowedRoles` / `*Commands`），统一迁入左侧栏 **「GitHub」控制台 › 快捷写指令与角色权限** 卡片，持久化至 `storage`（`issue_ops_config`，兼容旧配置自动迁移）。
  - 提供 **一键配置预设**（`GitHub 常用全套` / `精简英文` / `仅中文快捷`），默认内置丰富 GitHub 常用指令（`/assign`、`/cc`、`/owner`、`/unassign`、`/uncc`、`/label`、`/tag`、`/kind`、`/priority`、`/area`、`/unlabel`、`/remove-label` 及中文快捷指令），并支持 `/assign me` 自动指派自己。
  - **每条指令独立勾选可用角色**（`owner` / `maintainer` / `other`），例如可放行路人打标签而仍限制指派/去标签仅维护者可用。
- **评论支持指派 / 取消指派 / 加标签 / 去标签 + 单评论多指令共存（零新增权限）**：
  - 服务端新增 `addAppAssignees` / `removeAppAssignees` / `addAppLabels` / `removeAppLabels`（去标签 `404` 幂等成功）与 `issue_ops` WebSocket 消息（严格校验仓库权限）；`protocol.mjs` 在 `assigned` / `unassigned` 透传 `assignee`，在 `unlabeled` 透传 `removedLabel`。
  - 插件支持单行/多行混写自定义指派/去指派/加标签/去标签指令（默认 `/assign`、`/unassign`、`/label`、`/unlabel`，可在插件设置配置 `assignCommands` / `unassignCommands` / `labelCommands` / `unlabelCommands` 多别名，含中文指令；支持引号标签与逗号/空格分隔），忽略代码块与 URL，允许执行的角色读配置 **`issueOpsAllowedRoles`**（默认 `["owner", "maintainer"]`，实时生效），完成后自动发送简短回执（纯写操作不误唤醒 Bot）。
  - 单条评论支持同时命中多个 Bot 与同一 Bot 的多条规则（合并全部命中指令的提示词一起透传）。
- **根治提单/关单重复回复（三层防重，零新增权限）**：
  - 新增 `issueActions`（默认 `opened` / `reopened` / `labeled`，过滤 `status_changed` 等噪音）与 `prActions`（默认 `opened` / `reopened` / `ready_for_review` / `synchronize` / `closed`）插件多选设置，拦截均输出清晰 `info: Skipped ...` 日志。
  - 新增可配置的 **`eventDedupSeconds`（同单据防抖时长，默认 `30` 秒，范围 `0–300`，实时生效）**，状态持久化至 `storage`（`event_dedup_state`，上限 200 条，跨重载/升级有效）；同一 Issue/PR 连发的元数据事件只触发 1 次，人工新评论（`issue_comment`）不受影响。
  - 服务端 `protocol.mjs` 在 `issues.labeled` / `pull_request.labeled` 透传 `addedLabel`，插件端配置标签过滤时仅在**新贴上目标标签**时触发，贴无关标签不再误唤醒。

## 0.8.12 - 2027-01-01

- **安全校验加固（复审修复）**：`beginOAuthLogin()` 的 `data.authorizeUrl` 严格限制为 `https://github.com/login/oauth/authorize`（纯 JS 正则校验，不依赖沙箱缺失的 `URL` 对象，拒绝 `http:`、userinfo、`@`、自定义端口、反斜杠、`..` 与伪造后缀域名）；`openUrl` 同步收紧为仅允许 `https://github.com/` 或当前中转服务 HTTPS 域名。
- **跨重载不丢在途回复**：持久化 `delivery_meta`（上限 200 条），过滤掉的 CI 事件不落盘，确保插件升级/重载前已接收但在途未回完的 Bot 回复仍可正常发回 GitHub。
- **说明页与规范同步**：补齐 `settings.secret` 只读限制说明与外部链接白名单披露（仓库根目录新增 `AGENTS.md`）。

## 0.8.11 - 2027-01-01

- CI 过滤拦截日志改为 info 级别并写明具体原因（去掉 #0 后缀并回传中转 ack.reason）；同步补齐中英文插件 README 中的「CI 触发时机（多选）」与「CI 仅失败时触发」说明。

## 0.8.10 - 2027-01-01

- 新增 CI 触发时机多选设置（默认仅 completed）与「CI 仅失败时触发」开关，仅作用于 check_run / workflow_run，支持失败、超时、取消、需人工介入等状态过滤且修改实时生效。

## 0.8.9 - 2027-01-01

- 渠道连接身份改为显示 @GitHub账号名（暂停时追加「· 已暂停」），避免 Kettu 宿主显示「已连上 43 仓」生硬文案；detail 仍保留精简仓库计数。

## 0.8.8 - 2027-01-01

- 升级/重载后无感自动恢复 Bot 连接与控制台数据（零新增权限）：持久化 known_connections 并在重载、打开控制台或回复时自动核验 bots.list 并重连 WebSocket，同时清理已停用连接并避免当次手动关闭被误复活。

## 0.8.7 - 2027-01-01

- **按 Bot 多标签检测（或 / 且）**：侧栏「GitHub」控制台新增标签筛选栏，每个 Bot 可配置多个 GitHub 标签并选择 **满足任一（或）** 或 **全部满足（且）** 模式。
- **区分官方 GitHub 渠道标题**：`botChannels[0].title` 更新为 **「GitHub 实时助手」**（en: `GitHub Live Bot`），避免在外部渠道和连接弹窗中与 Kettu 官方内置 GitHub 撞名；左侧栏入口仍保持简短「GitHub」。
- **精简插件说明页**：移除 `plugin/README.md` 与 `plugin/README.en.md` 中的 `## 安装方式` 段落，直接从「快速上手」开始，并补齐多标签检测与单表情替换说明。
- **5 处 QA 实测修复**：中转服务 `/`、`/index.html`、`/health` 补齐 `HEAD` 支持；`doneReaction` 限定 `status === 'done'`（或未带状态）避免进度消息提前替换接单表情；为 `delivery.labels` 增加数组校验；刷新/退出时重置标签草稿；保存指令/标签后清空草稿以立即展示归一化结果。

## 0.8.6 - 2027-01-01

- **上架前文档更新**：安装说明统一前置为从 Kettu 市场（`@cuisongliu/github-relay-bot`）一键安装，移除全部 `git clone` 本地克隆安装说明。

## 0.8.5 - 2027-01-01

- **完成表情自动替换接单表情（仅保留 1 个表情）**：任务完成贴上「完成表情」（如 `👍`）时，服务端同步移除本 Bot 自己之前贴的「接单表情」（如 `👀`），不再同时挂两个表情，且绝不影响人类用户或其他 Bot 的表情。

## 0.8.4 - 2027-01-01

- **自选接单与完成表情（前后端联动）**：服务端支持 GitHub 全部标准表情（`eyes` / `+1` / `-1` / `rocket` / `hooray` / `heart` / `laugh` / `confused`）；侧栏顶部新增「接单表情」（默认 `👀`）与「完成表情」（默认 `不回`）下拉框，并自动在选了完成表情时将纯「收到」占位回复替换为表情以防刷屏。
- **每条指令支持独立选仓**：侧栏每条指派指令下方新增折叠式仓库抽屉（默认 `全部仓库 ▾`），可按组织限定单条指令仅在指定仓库生效，未命中仓库不误触发。
- **界面与文案全面简化**：渠道弹窗移除不再展示的 `note` 字段，仅留「默认指令」；外部渠道行显示精简为 `43 仓` / `已暂停`；`connection.noun` 更新为 `GitHub 实时助手` 以区分官方插件；优化桌面三列齐平、窄屏卡片式规则行与全宽投递表格。

## 0.8.3 - 2027-01-01

- **全局默认开关迁入控制台**：移除插件「设置」页中的 `requireTrigger` 开关，统一放入左侧栏「GitHub」控制台顶部状态卡片内（`default_require_trigger`），管理更集中。
- **修复外部渠道行重叠**：精简 `identity.label` 与渠道状态文本为超短仓库计数（如 `43` / `2` / `已暂停`），彻底解决窄行内与 `GitHub` 标题文字重叠的问题。
- **修复渠道弹窗默认指令说明**：移除未替换的字面量 `{{handle}}`，字段名更新为「默认指派指令（可选）」，明确留空自动使用 `/<Bot名>`。

## 0.8.2 - 2027-01-01

- **侧栏直改多条「指派指令」与专属提示词**：在左侧栏「GitHub」控制台每个 Bot 切换标签下方新增多行规则编辑器——每个 Bot 可配置多条指令（如 `/bug`、`/xa`、`/fix`），每条指令支持**独立的专属提示词（允许留空）**，并可单独开关「仅含以上指令时触发此 Bot」或一键恢复默认，保存后实时回显到渠道状态行；提示词注入在外部不可信内容标记之外，安全且不漏上下文。
- **多 Bot 混合路由优化**：同一仓库下支持部分 Bot 仅响应指派指令、部分 Bot 接收常规事件（如 `/bug` 仅路由 Bug Bot、`/xa` 仅路由需求 Bot、普通评论仅发给未开启严格指令开关的 Bot）。
- **文案统一**：将界面与文档中的「召唤指令」统一改称「指派指令」，示例更新为 `/bug`、`/xa`。

## 0.8.1 - 2027-01-01

- **全新 GitHub 猫耳实时 Bot 图标**：替换 `plugin/assets/icon.png` 为 `512×512` 透明圆角 PNG（深色 GitHub 风格 + 猫耳机器人面罩 + 翠绿双眼与在线圆点），同步刷新 `plugin/.kettu/screenshots/overview.png` 左上角徽章。
- **内置图标统一升级**：将 `plugin.json`（侧栏入口、主视图、兜底视图、命令面板动作）与 `main.js` 中 6 处通用 `globe` 图标升级为贴合 Git/GitHub 语义的 `pull-request`。
- **插件默认中文**：`plugin/README.md` 与 `plugin/CHANGELOG.md` 切换为简体中文默认（英文分别移至 `README.en.md` / `CHANGELOG.en.md`），并将安装提示代码块改为两行以修复 Marketplace「说明」页横向溢出；同步更新 `scripts/release.sh` 与 `plugin-release.yml`（Release 标题改为 `GitHub 实时助手 vX.Y.Z`）。

## 0.8.0 - 2027-01-01

- **支持按 Bot 自定义召唤指令**：在 Bot 渠道弹窗新增可选字段 `trigger`（如 `/bug`、`/kettu bug`、`!fix`），留空默认 **`/{{handle}}`**，并将 `howToAsk` 改为 **`/{{handle}} <task>`**，彻底告别误 `@` GitHub 真实账号；渠道状态行与侧栏切换胶囊同步显示该 Bot 的口令。
- **新增「仅含召唤指令时触发 Bot」开关（`requireTrigger`）**：在插件设置页开启后仅响应包含对应口令的事件（自动忽略代码块与 URL 路径里的斜杠），过滤普通评论与噪音。
- **服务端指令解析升级**：`server/src/protocol.mjs` 改为识别 `/kettu <handle>`、`/<handle>` 与 `!<handle>`，不再将 `@user` 误判为 Bot 召唤。
- **插件更名**：中文名更新为 **「GitHub 实时助手」**，英文名更新为 **「GitHub Live Bot」**，并同步更新场景预览图 `overview.png`。

## 0.7.6 - 2027-01-01

- 重新发布以恢复市场详情页自定义场景截图（overview.png）。

## 0.7.5 - 2027-01-01

- 在 `plugin/plugin.json` 补齐 `locales["zh-CN"].about` 与 `locales["en"].about` 完整中英文简介说明，符合 Kettu 官方 Marketplace 详情页元数据规范（未发布到市场）。

## 0.7.4 - 2027-01-01

- 将「监听事件」设置从手填逗号文本框升级为 **`multiselect` 多选下拉**，完整列出服务端支持的 7 类事件（`issues`、`issue_comment`、`pull_request`、`pull_request_review`、`pull_request_review_comment`、`check_run`、`workflow_run`），并监听 `settings.changed` 实时同步到中转服务。
- 新增自定义场景预览图 `plugin/.kettu/screenshots/overview.png` 与 `.kettu/listing.json`（含中英文示例与描述），替换掉 Kettu 默认的通用占位图。

## 0.7.3 - 2027-01-01

- 仓库默认 `README.md` 改为简体中文（英文移至 `README.en.md`），控制台 UI 与缺失语言环境变量默认回退为 `zh-CN`。
- 安装说明前置为「直接发 GitHub 链接给 Kettu Agent 安装最新版本」，同时保留 Release `.zip` 直链下载导入。
- 升级 `plugin-release.yml` 支持在 GitHub Actions 手动输入版本号自动同步更新 `plugin.json`、`main.js` 版本注释及双语 `CHANGELOG`，默认输出中文 Release 说明；新增本地一键发版脚本 `scripts/release.sh`。

## 0.7.2 - 2027-01-01

- 将中转服务地址与网络权限切换到 Sealos 美西区（`https://regokokhxkvd.usw-1.sealos.app`），解决 GitHub Webhook 投递到北京区跨境建连失败的问题。

## 0.7.1 - 2027-01-01

- 在未设置 `OWNER_GITHUB_IDS` 的多租户中转上，当来信作者 ID 与本机已登录的 GitHub OAuth 账号一致（`delivery.authorId === auth.githubId`）时自动识别为 `owner`，避免你本人发起的 Issue/评论被误降级为 `maintainer` 或在旧宿主上被拦截。
- 新增无敏感信息的结构化投递与回复诊断日志，便于在 `check_plugin` 中实时定位每条 Webhook 的路由与回复结果。

## 0.7.0 - 2027-01-01

- 将添加渠道弹窗中的手填 `repos` 文本框替换为 **「连接备注（可选）」**（`note`）：实测 Kettu `connection.fields` 不能为空且不支持弹窗内动态多选下拉，因此彻底移除误导性的手填仓库框，跨组织选仓 100% 统一放在左侧栏「GitHub」按 Bot 勾选。
- 填写的备注会同步展示在侧栏 Bot 切换胶囊及外部渠道状态行中。

## 0.6.1 - 2027-01-01

- 修复命令面板动作 `open-console`：改为调用 `ui.openView('status')` 直接打开左侧栏「GitHub」页面（避免宿主将 `action.run` 的 `open.view` 仅限于 `pane` 视图而报错）。

## 0.6.0 - 2027-01-01

- **纯安装零打扰（方案 A）**：移除 `status` 视图的 `page: true`，安装插件不再占满插件详情页；完整控制台迁移到 **左侧栏「GitHub」页面（`sidebar.page`）** 并新增命令面板快捷入口（`open-console`）。
- **按 Bot 独立选仓**：将单份全局 `selected_repos` 升级为 `bot_repos[connectionId]`，支持在控制台切换不同 Bot 分别勾选各自监听仓库；取消全选保存（0 仓）时自动将该 Bot 从服务端订阅移除以实现独立暂停，也支持一键恢复渠道弹窗的 `repos` 设置。
- **渠道行状态增强**：`bots.channelStatus` 与 `identity.label` 实时显示每个 Bot 的当前仓库范围与登录账号。
- 补齐仓库根目录与插件目录双语使用说明（`README.md`、`README.zh-CN.md`、`plugin/README*.md`）。

## 0.5.0 - 2027-01-01

- **完整保留 Kettu 原生「谁能叫它」与「智能体和模型」设置**：恢复按 Bot 独立 `connection` 模式，但移除 URL/Token 输入框，仅保留 1 个可选「仅监听这些仓库」字段（留空自动跟随控制台勾选）。
- 所有已连接的 Bot 依然共享同一次 GitHub OAuth 登录态与同一条出站 WebSocket。

## 0.4.0 - 2027-01-01

- 新增 **按组织分组的仓库选择器**：登录后清晰列出全部已开放的组织与仓库，支持搜索过滤、按组织一键全选/清空、单个仓库勾选与「监听全部」。
- 保存监听范围后持久化到本机 `storage` 并即时通过 WS `hello` 同步到中转服务，入站侧同步二次拦截未勾选仓库。
- `status-detail` 兜底视图同步展示已开放组织计数与当前监听范围。

## 0.3.1 - 2027-01-01

- 修复 OAuth 等待浏览器授权期间按钮被置灰 3 分钟无法重点的问题：支持随时点击「重新打开 GitHub 登录」或「取消等待」。

## 0.3.0 - 2026-12-31

- 新增 **GitHub OAuth 一键登录**（Orca 同款体验，装完无需手填任何地址或 Token）。服务端强制校验 `OWNER_GITHUB_IDS` 白名单，签发可撤销随机 Token（`kgr_*`，服务端仅存 SHA-256 哈希）并支持退出登录立即吊销。
- 网络权限从高危 **`network.custom`** 降级为普通 **`network:stgxuaxuewyn.sealosbja.site`**（仓库仅含公开域名，零密钥）。
- 控制台与 `detail` 兜底视图支持 **用 GitHub 登录**、等待授权状态、**在 GitHub 安装 / 选仓库** 与 **退出登录**。

## 0.2.0 - 2026-12-31

- 将 `botChannels` 升级为 `sharedApp: true`（所有 Bot 共享单条出站 WebSocket）。

## 0.1.0 - 2026-12-31

- 首次发布，配套 Sealos / Docker Node.js 中转服务端（`server/`）。
