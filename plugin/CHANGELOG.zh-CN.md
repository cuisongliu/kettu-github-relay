# 更新日志

## 0.3.1 - 2027-01-01

- 修复 OAuth 等待浏览器授权期间按钮被置灰 3 分钟无法重点的问题：支持随时点击「重新打开 GitHub 登录」或「取消等待」。

## 0.3.0 - 2026-12-31

- 新增 **GitHub OAuth 一键登录**（Orca 同款体验，装完无需手填任何地址或 Token）。服务端强制校验 `OWNER_GITHUB_IDS` 白名单，签发可撤销随机 Token（`kgr_*`，服务端仅存 SHA-256 哈希）并支持退出登录立即吊销。
- 网络权限从高危 **`network.custom`** 降级为普通 **`network:stgxuaxuewyn.sealosbja.site`**（仓库仅含公开域名，零密钥）。
- 控制台与 `detail` 兜底视图支持 **用 GitHub 登录**、等待授权状态、**在 GitHub 安装 / 选仓库** 与 **退出登录**。

## 0.2.0 - 2026-12-31

- 将 `botChannels` 升级为 `sharedApp: true`（所有 Bot 共享单条出站 WebSocket）。

## 0.1.0 - 2026-12-31

- 首次发布，配套 Sealos / Docker Node.js 中转服务端（`server/`）。
