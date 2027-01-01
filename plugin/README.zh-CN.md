# GitHub 自建中转 Bot（Kettu 插件）

**纯安装零打扰、零手填地址/Token、按 Bot 独立选仓**，并完整保留 Kettu 原生「谁能叫它」与「智能体和模型」设置。

## 安装方式（免 clone）

1. 直接下载安装包：[**github-relay-bot.zip**](https://github.com/cuisongliu/kettu-github-relay/releases/latest/download/github-relay-bot.zip)。
2. 打开 Kettu **Marketplace（市场）› Add（添加）› From a folder or file…**，直接选下载的 `.zip` 文件。
3. 核对权限（`bots.bridge`、`network:regokokhxkvd.usw-1.sealos.app`、`system.open`）后点 **Install**。

*（也可直接发链接 `https://github.com/cuisongliu/kettu-github-relay/tree/main/plugin` 给 Kettu Agent 安装。）*

## 使用步骤

1. **纯安装**：安装本身只加载元数据与权限，不会弹窗登录，也不会主动联网。
2. **登录一次 GitHub**：打开 Kettu 左侧栏 **「GitHub」** 页面（或命令面板搜 **「打开 GitHub 中转控制台」**），点一次 **「用 GitHub 登录」**。
3. **加入 Bot 渠道**：在任意 Bot 的 **设置 › 外部渠道 › + 连接 GitHub** 添加渠道（保留「谁能叫它」和「智能体和模型」）。
4. **按 Bot 独立选仓**：回到左侧栏 **「GitHub」** 页面切换不同 Bot（如 `@plugin`、`@bug`），分别勾选并保存各自监听的仓库。每个 Bot 的外部渠道行会实时回显各自在线状态与仓库范围。

## 数据流向披露

- 插件**仅连接**公开中转域名 `https://regokokhxkvd.usw-1.sealos.app`（普通权限 `network:regokokhxkvd.usw-1.sealos.app`）。
- **仓库内不含任何 Token、Client Secret 或私钥。** 支持任意 GitHub 账号登录，服务端按 `/user/installations` **严格隔离各自有权访问的仓库**（陌生人绝看不到你的私有仓库或接收你的 Webhook）；签发可撤销随机 Token（`kgr_*`，服务端仅存 SHA-256 哈希）。
- 不直接访问 `api.github.com`，不读写本机文件、不运行命令，也不经过 Kettu 云端。

完整使用与自部署说明见 [../README.zh-CN.md](../README.zh-CN.md)（[English](../README.md)）。
