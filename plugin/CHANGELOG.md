# Changelog

## 0.1.0 - 2026-12-31

- Initial release of `github-relay-bot` paired with the self-hosted Sealos / Docker Node.js relay server (`server/`).
- Switched relay backend from Cloudflare Workers to a Node.js 22+ container (`node:sqlite` + `ws` + native `node:crypto` supporting PKCS#1 & PKCS#8 PEM directly).
- Added multiplexed outbound WebSocket client (`botChannels` + `bots.bridge` + `network.custom`), exponential backoff reconnect, `hello`/`ping`/`ack` protocol, and `eyes` reaction + `<app>[bot]` reply routing.
- Added sandboxed custom setup/status console (`status`) with a `detail` fallback (`status-detail`), supporting light/dark theme tokens, narrow screens, bilingual copy (`en` / `zh-CN`), and empty/loading/error states.
- Added `olderKettu` compatibility guard dropping bot and non-owner deliveries on older Kettu hosts without role filtering.
- Added pure-regex relay URL parser to avoid relying on unavailable `URL` globals inside the Kettu sandbox.
