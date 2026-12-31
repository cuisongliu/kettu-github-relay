# GitHub 自建中转 Bot（Kettu 插件）

通过你**自建的 Cloudflare Worker + GitHub App**，将 GitHub 的 Issue、PR、Review 与 CI 事件实时推送到 Kettu Bot，并以独立 `<app>[bot]` 身份回帖。

## 数据流向披露

- 本插件**仅连接**你在设置或 Bot 连接中填写的自建 Cloudflare Worker 域名（`network.custom`）。
- 插件不会直接访问 `api.github.com`，不会读写本机文件、不运行命令，也不经过 Kettu 云端中转。
- `RELAY_AUTH_TOKEN` 仅存于本机钥匙串，仅作为 `Bearer` 请求头发送至你的 Worker 地址。
- 回复与 `eyes` 表情由 Worker 使用 GitHub App 的短效 Installation Token 发布，不顶着你的个人账号回帖。

## 快速接入

1. 将仓库内 `worker/` 部署至 Cloudflare Workers，并设置 `RELAY_AUTH_TOKEN`。
2. 在浏览器打开 `<your-worker>/setup`，一键通过 GitHub App Manifest 创建 App；使用 `scripts/convert-pem.sh` 将私钥转为 PKCS#8 后通过 `wrangler secret put` 上传。
3. 可在插件设置页填写 **中转 Worker 地址** 与 **中转鉴权 Token**，立即启用状态控制台。
4. 在目标 Bot 的 **设置 › 入口 › 添加外部渠道 › GitHub（自建中转）** 中填写相同信息并启动连接。
