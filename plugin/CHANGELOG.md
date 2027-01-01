# Changelog

## 0.3.1 - 2027-01-01

- Fixed OAuth login button staying disabled for 3 minutes when authorization failed or was closed; added **Retry GitHub sign-in** and **Cancel** actions.

## 0.3.0 - 2026-12-31

- Added **GitHub OAuth one-click sign-in** (Orca-style, zero manual URL/Token entry). Server verifies `OWNER_GITHUB_IDS` allowlist, issues revocable `kgr_*` session tokens stored as SHA-256 hashes, and supports immediate `/v1/auth/logout` revocation.
- Downgraded network permission from high-risk `network.custom` to normal `network:stgxuaxuewyn.sealosbja.site` (public domain only; zero secrets in repo).
- Updated custom console and `status-detail` fallback with **Sign in with GitHub**, waiting state, **Install / Manage Repos**, and **Sign out** actions.

## 0.2.0 - 2026-12-31

- Switched `botChannels` to `sharedApp: true` (one shared WebSocket across all Bots).

## 0.1.0 - 2026-12-31

- Initial release with Sealos / Docker Node.js relay server (`server/`).
