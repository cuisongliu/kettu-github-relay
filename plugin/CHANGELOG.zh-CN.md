# 更新日志

## 0.2.0 - 2026-12-31

- 将 `botChannels` 升级为 **`sharedApp: true`**（对齐 Orca 体验）：只需在插件设置页填写 **1 次** `relayUrl` 与 `RELAY_AUTH_TOKEN`，所有 Kettu Bot 直接共享同一条出站 WebSocket 连接。
- 移除每个 Bot 重复填写的地址/Token/事件表单，修复长说明文案被截断的问题。
- 控制台主按钮改为 **「在 GitHub 安装 / 选仓库」**，安装 App 时直接选择仓库；消息进来后按 `@handle` 与 Bot `scope` 自动路由。
- 控制台新增 **「重连」** 按钮，修改配置后立即重连生效。

## 0.1.0 - 2026-12-31

- 首次发布 `github-relay-bot` 插件与配套的 Sealos / Docker Node.js 自建中转服务（`server/`）。
- 支持出站 WebSocket、`olderKettu` 兼容保护、自定义控制台与 `detail` 兜底、纯正则 URL 校验。
