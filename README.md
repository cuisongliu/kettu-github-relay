# kettu-github-relay

简体中文 | [English](README.en.md)

基于 **自建 GitHub App + Sealos/Docker Node.js 中转服务（`node:sqlite`）+ Kettu Bot 渠道插件（`github-relay-bot`）** 的实时 Webhook 中转方案。

开发计划见 [Issue #1](https://github.com/cuisongliu/kettu-github-relay/issues/1)。

## 核心特性（v0.8.0）

![GitHub 实时助手概览](plugin/.kettu/screenshots/overview.png)

- **纯安装零打扰**：安装插件时只是安装插件——插件详情页不再塞登录/状态大卡片，加载时零网络请求。
- **侧边栏独立控制台（`sidebar.page`）+ 命令面板入口（`open-console`）**：只需用 GitHub 登录一次（零手填地址、零手填 Token），即可浏览已开放的组织/仓库并查看最近 Webhook 投递记录。
- **按 Bot 独立选择仓库**：在侧边栏「GitHub」控制台顶部切换不同 Bot（如 `@plugin`、`@bug`），**为每个 Bot 分别勾选并保存各自监听的仓库**；也可在添加渠道弹窗里手填 `repos`（逗号分隔 `owner/repo`）。所有 Bot 共享 1 次 OAuth 登录和 1 条出站长连接，事件严格按 Bot 隔离投递。
- **完整保留 Kettu 原生设置**：保留 `botChannels[].connection` 模式，因此每个 Bot 都能独立配置 **「谁能叫它」** 与 **「智能体和模型」**；外部渠道列表通过 `bots.channelStatus` 实时回显每个 Bot 的在线状态与当前监听范围。
- **多租户隔离安全**：支持公开使用；服务端按 GitHub `/user/installations` 严格隔离每个人有权访问的仓库、投递记录与回复权限。

## 如何安装这个插件（免 `git clone`）

### 方式一：直接发 GitHub 链接给 Kettu Agent 安装最新版（推荐）

在任意 Kettu 对话里直接复制发送下面这句话，即可自动安装最新版本：

```text
请安装最新版本 GitHub 实时助手 插件：https://github.com/cuisongliu/kettu-github-relay/tree/main/plugin
```

### 方式二：下载 Release `.zip` 安装包导入

1. 点击直接下载最新版：[**github-relay-bot.zip**](https://github.com/cuisongliu/kettu-github-relay/releases/latest/download/github-relay-bot.zip)（或在 [Releases 页面](https://github.com/cuisongliu/kettu-github-relay/releases) 查看历史版本与中文更新说明）。
2. 打开 Kettu：**Marketplace（市场）› Add（添加）› From a folder or file…（从文件夹或文件…）**，直接选中下载的 `.zip` 文件。
3. 核对权限卡片（`bots.bridge`、`network:regokokhxkvd.usw-1.sealos.app`、`system.open`）后点 **Install（安装）**。
4. 安装过程**不会**自动弹出登录，也不会发起任何网络请求。

<details>
<summary>方式三：开发者本地目录安装</summary>

1. `git clone https://github.com/cuisongliu/kettu-github-relay.git`
2. 打开 **Marketplace › Add › From a folder or file…**，选择仓库内的 **`plugin/` 子目录**（不要选仓库根目录）。
3. 后续更新：`git pull` 后在插件菜单点 **Reload（重新加载）** 即可，登录态与选仓记录会保留。

</details>

## Kettu 插件使用说明

### 1. 一键登录 GitHub（只需一次）
- 点击 Kettu 左侧边栏的 **「GitHub」** 页面（或按 `Cmd/Ctrl + K` 搜索 **「打开 GitHub 中转控制台」**）。
- 点击 **「用 GitHub 登录」**，在浏览器完成 OAuth 授权。
- 若需给 GitHub App 增加或移除组织/仓库授权，点控制台右上角 **「在 GitHub 增删授权」**。

### 2. 将 GitHub 加入任意 Bot 的外部渠道
- 进入目标 Bot 的 **设置 › 外部渠道 › + 连接 GitHub**。
- **召唤指令（可选）**：例如填 `/bug`、`/kettu bug` 或 `!fix`；留空默认 **`/{{handle}}`**（例如 `@bug` → **`/bug`**，绝不会误 `@` 真实 GitHub 用户）。
- **连接备注（可选）**：可留空，或填简短标签（如 `前端组`），会与召唤指令一起显示在渠道状态行。
- 按需设置 **「谁能叫它」**（你 / 维护者 / 其他人）和 **「智能体和模型」**，点保存。
  - *说明：若尚未登录，保存校验会提示你先到左侧栏「GitHub」完成一次登录。*

### 3. 为不同 Bot 分别勾选不同仓库
- 回到左侧栏 **「GitHub」** 页面，顶部会出现所有已接入 GitHub 渠道的 Bot 切换胶囊（例如 `@plugin`、`@bug`）。
- 选中某个 Bot → 搜索/按组织勾选该 Bot 要监听的仓库 → 点 **「保存 @handle（N）」**。
- 变更会立刻同步到中转服务，并刷新 **Bot › 外部渠道** 行里的状态标签（如 `@cuisongliu · sealos-apps/manta`、`全部 43 仓` 或 `已暂停（0 仓）`）。
- 如果想临时暂停某个 Bot 而不删除渠道，把该 Bot 的仓库全部取消勾选并保存即可（插件会将其从服务端订阅中移除，不再误接消息）。

### 4. 触发与回复规则
- 监听事件可在插件 **设置 › 监听事件（多选）** 中直接勾选（默认全选：`issues`、`issue_comment`、`pull_request`、`pull_request_review`、`pull_request_review_comment`、`check_run`、`workflow_run`），修改后实时同步。
- 默认使用 **`/<handle>`**（如 `/bug 排查一下`）触发对应 Bot，或使用你在渠道弹窗里自定义的口令（如 `/kettu bug`、`!fix`），自动忽略代码块与 URL 路径中的斜杠，也不会误 `@` GitHub 账号。
- 若不想被普通评论/CI 刷屏，打开插件设置页的 **「仅含召唤指令时触发 Bot」** 开关即可。
- 任务被接收后，GitHub App 会先回 👀（`eyes`），完成后以 `<app>[bot]` 身份回复。

### 5. 常见问题排查
- **提示未登录 / 登录已失效**：打开左侧栏「GitHub」重新点「用 GitHub 登录」。
- **看不到某个组织或仓库**：确认 GitHub App 已安装到该组织/仓库，然后点「刷新」（或「在 GitHub 增删授权」）。
- **外部渠道显示离线 / 重连**：打开左侧栏「GitHub」查看「本机长连接」状态并点「重连」；如中转服务重启过，确认 `GET /health` 返回正常。
- **插件页看不到旧的大卡片**：这是 v0.6.0 刻意的设计调整，让安装页保持干净，控制台已迁移到左侧栏「GitHub」。

## 架构说明

- **`server/`**：轻量 Node.js 22+ 容器（`node:http` + `node:crypto` + `node:sqlite` + `ws`），校验 `X-Hub-Signature-256`、`X-GitHub-Delivery` 幂等去重、裁剪消息体（≤ 16 KB）、SQLite 离线暂存队列，并通过 RS256 JWT + Installation Token 以 `<app>[bot]` 回复/点赞。原生同时兼容 PKCS#1 和 PKCS#8 私钥。
- **`plugin/`**：Kettu 插件（`bots.bridge`、`network:regokokhxkvd.usw-1.sealos.app`、`system.open`），仓库零密钥，含 `olderKettu` 兼容保护、外部发言 `<github-untrusted-content>` 隔离包裹、按 Bot 独立选仓，以及侧边栏自定义控制台 + `detail` 兜底页。
- **`contracts/protocol.md`**：HTTP / WebSocket 通信协议。
- **`.github/workflows/server-image.yml`**：自动构建发布 `ghcr.io/cuisongliu/kettu-github-relay` 镜像。

## 自部署到 Sealos App Launchpad

1. 推送代码触发 GitHub Actions 发布 `ghcr.io/cuisongliu/kettu-github-relay:latest`（或使用 `server/Dockerfile` 自建镜像）。
2. 在 **Sealos App Launchpad** 创建应用：
   - 镜像：`ghcr.io/cuisongliu/kettu-github-relay:latest`
   - 容器端口：`8080`（开启**公网访问**获取 HTTPS 域名）
   - 配置建议：`0.1 CPU / 256 MiB`
   - 存储卷：挂载 `1 GiB` PVC 到 `/data`（容器启动脚本自动处理目录权限）
   - 初始环境变量：
     - `RELAY_AUTH_TOKEN`：`openssl rand -hex 32` 生成
     - `PUBLIC_URL`：你的 Sealos 公网 HTTPS 地址（末尾不带 `/`）
     - *(可选)* `OWNER_GITHUB_IDS`：逗号分隔的 GitHub 数字用户 ID（需要限制仅指定账号登录时填写）
3. 浏览器打开 `https://<你的域名>/setup`（HTTP Basic Auth：用户名任意如 `admin`，密码填 `RELAY_AUTH_TOKEN`），一键通过 Manifest 流程创建 GitHub App。
4. 将 `APP_SLUG`、`GITHUB_APP_ID`、`GITHUB_WEBHOOK_SECRET`、`GITHUB_APP_CLIENT_ID`、`GITHUB_APP_CLIENT_SECRET` 与私钥（推荐挂载文件 `GITHUB_APP_PRIVATE_KEY_FILE=/etc/secrets/github-app.pem`，也支持 `GITHUB_APP_PRIVATE_KEY_B64` / `GITHUB_APP_PRIVATE_KEY`）配进环境变量并重启。
5. 在 GitHub App 设置页完成两项配置：
   - **General › Identifying and authorizing users**：`Redirect URI` 填 `https://<你的域名>/auth/callback`。
   - **Credentials › Client secrets**：新建 Secret 并填入 `GITHUB_APP_CLIENT_SECRET`。
   - *(若只允许你自己/自己组织安装该 App)*：确保归属在目标账号/组织下，并保持安装范围为 **Only on this account**。
6. 访问 `https://<你的域名>/health`，确认 `"appConfigured": true` 与 `"oauthConfigured": true`。

## 发版本流程（自动改版本号与文件）

- **在 GitHub 页面一键发版（推荐）**：打开仓库 **Actions › Plugin Release Package › Run workflow**，填入 `version`（如 `0.8.1`）和 `notes_zh`（中文更新说明），CI 会自动更新 `plugin/plugin.json`、`plugin/sh.kettu/main.js` 版本注释、`plugin/CHANGELOG.md`、`plugin/CHANGELOG.en.md`，提交回 `main`，打 `v0.8.1` tag，并生成带中文更新说明的 Release `.zip` 包。
- **本地脚本发版**：
  ```bash
  ./scripts/release.sh 0.8.0 "本次中文更新说明" "Optional English note"
  ```
- **服务端自动发布**：修改 `server/` 并合并到 `main` 后，GitHub Actions 会自动构建镜像并用 `secrets.KUBE_B64` 滚动更新 `statefulset/kettu-github-relay`。

## 本地测试

```bash
cd server && npm install && npm test
cd ../plugin && npm test
```

插件数据流向披露见 [plugin/README.md](plugin/README.md)（[English](plugin/README.en.md)）。
