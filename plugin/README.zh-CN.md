# GitHub 自建中转 Bot（Kettu 插件）

**Orca 同款体验：零手填地址、零手填 Token。** 安装后在控制台点一次 **「用 GitHub 登录」**，授权并选好仓库即可让所有 Kettu Bot 共享实时监听。

## 数据流向披露

- 插件**仅连接**公开中转域名 `https://stgxuaxuewyn.sealosbja.site`（权限已从高危 `network.custom` 降级为普通 `network:stgxuaxuewyn.sealosbja.site`）。
- **仓库内不含任何 Token、Client Secret 或私钥。** 支持任意 GitHub 账号登录，服务端按 `/user/installations` **严格隔离各自有权访问的仓库**（陌生人绝看不到你的私有仓库或接收你的 Webhook）；签发可撤销随机 Token（`kgr_*`，服务端仅存 SHA-256 哈希）。
- 不直接访问 `api.github.com`，不读写本机文件、不运行命令，也不经过 Kettu 云端。
