# 更新日志

## 0.1.0 - 2026-12-31

- 首次发布 `github-relay-bot` 插件与配套的 Sealos / Docker Node.js 自建中转服务（`server/`）。
- 中转服务端从 Cloudflare Workers 切换为轻量 Node.js 22+ 容器（`node:sqlite` + `ws` + 原生 `node:crypto`，直吃 PKCS#1/PKCS#8 私钥无需转换）。
- 支持出站多路复用 WebSocket（`botChannels` + `bots.bridge` + `network.custom`）、断线指数退避重连、`hello`/`ping`/`ack` 协议，以及经中转以 `<app>[bot]` 身份回帖和贴 `eyes` 表情。
- 提供离线沙箱自定义控制台视图（`status`）与 `detail` 兜底视图（`status-detail`），适配浅色/深色主题 CSS 变量、窄屏布局、中英文文案及空态/加载/错误态。
- 增加 `olderKettu` 兼容保护：在不支持角色筛选的旧版 Kettu 上自动丢弃 Bot 与非 Owner 消息。
- 将中转 URL 解析改为纯正则实现，修复 Kettu 沙箱无全局 `URL` 构造函数导致的校验误报。
