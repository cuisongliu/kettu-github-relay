# GitHub 自建中转 Bot（Kettu 插件）

通过你**自建的 Sealos / Docker 中转服务 + GitHub App**，将 GitHub 的 Issue、PR、Review 与 CI 事件实时推送到 Kettu Bot，并以独立 `<app>[bot]` 身份回帖。

## 数据流向披露

- 本插件**仅连接**你在设置或 Bot 连接中填写的自建中转服务地址（`network.custom`）。
- 插件不会直接访问 `api.github.com`，不会读写本机文件、不运行命令，也不经过 Kettu 云端中转。
- `RELAY_AUTH_TOKEN` 仅存于本机钥匙串，仅作为 `Bearer` 请求头发送至你的中转地址。
- 回复与 `eyes` 表情由你的中转服务使用 GitHub App 的短效 Installation Token 发布，不顶着你的个人账号回帖。

## 快速接入

1. 在 Sealos App Launchpad 部署仓库内 `server/` Docker 镜像，设置 `RELAY_AUTH_TOKEN` 与 `PUBLIC_URL`，开启公网 HTTPS 地址（端口 `8080`）。
2. 在浏览器打开 `<your-relay>/setup`（弹窗鉴权：用户名任意如 `admin`，密码填 `RELAY_AUTH_TOKEN`），可按需填写目标组织并勾选是否允许跨组织安装（默认 `public: true`），一键创建 GitHub App；将 `APP_SLUG`、`GITHUB_APP_ID`、`GITHUB_WEBHOOK_SECRET`、`GITHUB_APP_PRIVATE_KEY`（Node.js 原生支持 PKCS#1/PKCS#8，无需转换格式）填入 Sealos 环境变量并重启。
3. 可在插件设置页填写 **中转服务地址** 与 **中转鉴权 Token**，立即启用状态控制台。
4. 在目标 Bot 的 **设置 › 入口 › 添加外部渠道 › GitHub（自建中转）** 中填写相同信息并启动连接。
