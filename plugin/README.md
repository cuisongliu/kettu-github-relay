# GitHub 实时助手（Kettu 插件）

**纯安装零打扰、一键 GitHub OAuth 登录、按 Bot 与指令独立选仓、多标签检测（或/且）与单表情自动替换**，完整保留 Kettu 原生「谁能叫它」与「智能体和模型」设置。

## 快速上手

1. **安装零打扰**：安装只加载元数据与权限，不会弹窗登录，也不会主动联网。
2. **登录一次 GitHub**：打开 Kettu 左侧栏 **「GitHub」** 页面（或命令面板搜 **「打开 GitHub 中转控制台」**），点一次 **「用 GitHub 登录」**，在 GitHub 勾选要开放的组织或仓库。
3. **接入 Bot 渠道**：在任意 Bot 的 **设置 › 外部渠道 › + 连接 GitHub 实时助手** 打开渠道（可留空，默认使用 `/Bot名`）。
4. **按 Bot 自由配置**：回到左侧栏 **「GitHub」** 页面，所有设置均收拢到单个 Bot 卡片内（插件「设置」页保持零项）：
   - **监听仓库**：跨组织为每个 Bot 独立勾选监听范围。
   - **多条指令、一键模板与独立角色**：如 `/bug`、`/xa`、`/fix`，每条可配独立提示词、限定仓库、允许角色（`owner` / `maintainer` / `other`）与动作类型（`普通触发` / `指派` / `取消指派` / `加标签` / `去标签`）；内置 **一键写入指令** 按钮（`GitHub 常用全套` / `精简英文` / `仅中文快捷`），点一下直接写入当前 Bot 的指令列表上方，不再硬编码内置。支持单评论多指令共存与 `/assign me`，纯写操作不误唤醒 Bot。
   - **标签检测**：为每个 Bot 配置多个 GitHub 标签，支持 **满足任一（或）** / **全部满足（且）**；配置标签过滤时，`labeled` 仅在**新贴上目标标签**时触发。
   - **事件与防抖（折叠面板，实时生效）**：按 Bot 独立配置监听事件（7 类）、CI 触发时机（默认仅 `completed`）、**CI 仅失败时触发**、Issue / PR 触发时机（默认过滤 `status_changed` 等噪音）与 **同单据防抖时长（秒，默认 `30`，填 `0` 关闭；人工新评论不受影响）**。
   - **接单 / 完成表情**：默认接单贴 `👀`，完成贴上 `👍` / `🚀` 等表情时自动移除 `👀`（只保留 1 个表情）；纯「收到」占位回复自动转为表情防刷屏。

## 数据流向披露

- 插件**仅连接**公开中转域名 `https://regokokhxkvd.usw-1.sealos.app`（普通权限 `network:regokokhxkvd.usw-1.sealos.app`）；所有通过 `system.open` 打开的外部链接均严格校验为 `https://github.com/`（OAuth 仅限 `/login/oauth/authorize`）或该中转服务 HTTPS 域名。
- **仓库内不含任何 Token、Client Secret 或私钥。** 支持任意 GitHub 账号登录，服务端按 `/user/installations` 严格隔离各自有权访问的仓库；签发可撤销随机 Token（`kgr_*`，服务端仅存 SHA-256 哈希；因 Kettu Plugin API v1 的 `settings.secret` 为只读、无脚本写入接口，动态签发的会话 Token 暂存于插件本机 `storage`）。
- 不直接访问 `api.github.com`，不读写本机文件、不运行命令，也不经过 Kettu 云端。

完整说明与自部署教程见 [../README.md](../README.md)（[English](../README.en.md) · [插件英文说明](README.en.md)）。
