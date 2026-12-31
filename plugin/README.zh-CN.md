# GitHub 自建中转 Bot（Kettu 插件）

全局只需配置 **1 次**自建 Sealos / Docker 中转地址与 Token，安装 GitHub App 时直接选仓库（**Orca 同款 `sharedApp: true` 体验**），所有 Kettu Bot 直接共享同一条实时 WebSocket。

## 数据流向披露

- 本插件**仅连接**你在插件设置中填写的自建中转服务地址（`network.custom`）。
- 插件不会直接访问 `api.github.com`，不会读写本机文件、不运行命令，也不经过 Kettu 云端中转。
- `RELAY_AUTH_TOKEN` 仅存于本机钥匙串，仅作为 `Bearer` 请求头发送至你的中转地址。
- 回复与 `eyes` 表情由你的中转服务使用 GitHub App 的短效 Installation Token 发布，不顶着个人账号回帖。

## 一次配置，全局共享

1. 在 Sealos App Launchpad 部署 `server/` 镜像，配置 `RELAY_AUTH_TOKEN` 与 `PUBLIC_URL`。
2. 浏览器访问 `<your-relay>/setup`（Basic 鉴权：用户名任意如 `admin`，密码为 `RELAY_AUTH_TOKEN`）一键创建 App，并在 GitHub 安装时选择要监听的组织/仓库。
3. 在本插件设置页填 **1 次** **中转服务地址** 与 **RELAY_AUTH_TOKEN**。
4. 在任意 Bot 的 **设置 › 入口** 开启 **GitHub** 开关即可（可按需设 `scope` 过滤仓库），无需再重复填地址、Token 或长事件串。
