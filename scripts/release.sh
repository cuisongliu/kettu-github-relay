#!/usr/bin/env bash
set -euo pipefail

if [[ $# -lt 1 ]]; then
  echo "用法: ./scripts/release.sh <version> [中文更新说明] [English release note]" >&2
  exit 1
fi

VERSION="$1"
NOTE_ZH="${2:-版本发布与常规更新。}"
NOTE_EN="${3:-Release update and maintenance.}"

if [[ ! "${VERSION}" =~ ^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$ ]]; then
  echo "版本号格式无效: ${VERSION}（示例: 0.8.0）" >&2
  exit 1
fi

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "${REPO_ROOT}"

VERSION="${VERSION}" NOTE_ZH="${NOTE_ZH}" NOTE_EN="${NOTE_EN}" node - <<'NODE'
const fs = require('node:fs')
const version = process.env.VERSION
const date = new Date().toISOString().slice(0, 10)
const noteZh = process.env.NOTE_ZH.trim()
const noteEn = process.env.NOTE_EN.trim()

const manifestPath = 'plugin/plugin.json'
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
manifest.version = version
fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)

const mainPath = 'plugin/sh.kettu/main.js'
const mainSrc = fs.readFileSync(mainPath, 'utf8')
fs.writeFileSync(
  mainPath,
  mainSrc.replace(/GitHub (?:Relay|Live) Bot plugin \(v[0-9A-Za-z.-]+\):/, `GitHub Live Bot plugin (v${version}):`),
)

const zhPath = 'plugin/CHANGELOG.zh-CN.md'
const zh = fs.readFileSync(zhPath, 'utf8')
if (!zh.includes(`## ${version} `)) {
  fs.writeFileSync(zhPath, zh.replace(/^# 更新日志\r?\n/, `# 更新日志\n\n## ${version} - ${date}\n\n- ${noteZh}\n`))
}

const enPath = 'plugin/CHANGELOG.md'
const en = fs.readFileSync(enPath, 'utf8')
if (!en.includes(`## ${version} `)) {
  fs.writeFileSync(enPath, en.replace(/^# Changelog\r?\n/, `# Changelog\n\n## ${version} - ${date}\n\n- ${noteEn}\n`))
}
NODE

(cd plugin && npm test)
echo "已更新版本至 v${VERSION}（plugin.json、main.js、CHANGELOG.zh-CN.md、CHANGELOG.md）且单测通过。"
echo "接下来可执行："
echo "  git add plugin/plugin.json plugin/sh.kettu/main.js plugin/CHANGELOG.zh-CN.md plugin/CHANGELOG.md"
echo "  git commit -m \"chore(release): v${VERSION}\""
echo "  git tag -a v${VERSION} -m \"GitHub Live Bot v${VERSION}\""
echo "  git push origin main --tags"
