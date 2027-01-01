# GitHub 实时助手（Kettu 插件）

**纯安装零打扰、一键 GitHub OAuth 登录、按 Bot 独立跨组织选仓与自定义 `/指令`**，完整保留 Kettu 原生「谁能叫它」与「智能体和模型」设置。

## 安装方式

1. **从 Kettu 市场安装（推荐）**：打开 Kettu **市场（Marketplace）**，搜索 **「GitHub 实时助手」**（`@cuisongliu/github-relay-bot`）一键安装。
2. **或发链接给 Kettu Agent 安装最新版**：
   ```text
   安装最新版本 GitHub 实时助手插件：
   https://github.com/cuisongliu/kettu-github-relay/tree/main/plugin
   ```
3. **或下载 Release `.zip` 手动导入**：获取 [**github-relay-bot.zip**](https://github.com/cuisongliu/kettu-github-relay/releases/latest/download/github-relay-bot.zip)，在 Kettu **市场 › 添加 › 从文件夹或文件…** 选中安装。

## 快速上手

1. **纯安装**：安装只加载元数据与权限，不会弹窗登录，也不会主动联网。
2. **登录一次 GitHub**：打开 Kettu 左侧栏 **「GitHub」** 页面（或命令面板搜 **「打开 GitHub 中转控制台」**），点一次 **「用 GitHub 登录」**。
3. **接入 Bot 渠道**：在任意 Bot 的 **设置 › 外部渠道 › + 连接 GitHub** 添加渠道（可选填自定义**指派指令**，如 `/bug`、`/xa`、`!fix`，留空默认 `/<handle>`，避免误 `@` GitHub 用户）。
4. **随时改多条指派指令与选仓**：回到左侧栏 **「GitHub」** 页面切换不同 Bot，即可为每个 Bot 添加**多条指派指令**（如 `/bug`、`/xa`），每条指令可填**不同的专属提示词（允许留空）**，独立开启/关闭「仅含以上指令时触发此 Bot」，并跨组织勾选各自监听的仓库。

## 数据流向披露

- 插件**仅连接**公开中转域名 `https://regokokhxkvd.usw-1.sealos.app`（普通权限 `network:regokokhxkvd.usw-1.sealos.app`）。
- **仓库内不含任何 Token、Client Secret 或私钥。** 支持任意 GitHub 账号登录，服务端按 `/user/installations` 严格隔离各自有权访问的仓库；签发可撤销随机 Token（`kgr_*`，服务端仅存 SHA-256 哈希）。
- 不直接访问 `api.github.com`，不读写本机文件、不运行命令，也不经过 Kettu 云端。

完整说明与自部署教程见 [../README.md](../README.md)（[English](../README.en.md) · [插件英文说明](README.en.md)）。
