#!/usr/bin/env bash
set -euo pipefail

if [[ $# -lt 1 ]]; then
  echo "Usage: $0 <github-app-private-key.pem> [output-pkcs8.pem]" >&2
  exit 1
fi

INPUT="$1"
OUTPUT="${2:-${INPUT%.pem}.pkcs8.pem}"

if [[ ! -f "$INPUT" ]]; then
  echo "File not found: $INPUT" >&2
  exit 1
fi

openssl pkcs8 -topk8 -inform PEM -outform PEM -nocrypt -in "$INPUT" -out "$OUTPUT"
chmod 600 "$OUTPUT"
echo "Converted PKCS#1 -> PKCS#8: $OUTPUT"
echo "Upload to Cloudflare Worker with:"
echo "  npx wrangler secret put GITHUB_APP_PRIVATE_KEY < \"$OUTPUT\""
