# Changelog

## 0.2.0 - 2026-12-31

- Switched `botChannels` to `sharedApp: true` (Orca-style UX): enter `relayUrl` and `RELAY_AUTH_TOKEN` **once** in plugin settings, and share a single outbound WebSocket across all Kettu Bots.
- Removed per-Bot duplicate URL/Token/events forms and fixed truncated field descriptions.
- Promoted **Install / Manage Repos** button in the custom console so repositories are picked directly when installing the GitHub App on GitHub; Kettu routes incoming deliveries via `@handle` and each Bot's `scope`.
- Added **Reconnect** action in the custom console to apply setting changes immediately.

## 0.1.0 - 2026-12-31

- Initial release of `github-relay-bot` paired with the self-hosted Sealos / Docker Node.js relay server (`server/`).
- Added multiplexed outbound WebSocket client, `olderKettu` compatibility guard, custom console (`status`) + `detail` fallback (`status-detail`), and pure-regex URL validation.
