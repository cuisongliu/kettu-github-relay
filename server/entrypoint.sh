#!/bin/sh
set -eu

DATA_DIR="${DATA_DIR:-/data}"
mkdir -p "$DATA_DIR"

# Kubernetes / Sealos PVCs default to root:root when fsGroup is not set.
# Fix ownership once at startup, then drop privileges to the non-root node user.
if [ "$(id -u)" -eq 0 ]; then
  chown -R node:node "$DATA_DIR"
  exec su-exec node "$@"
fi

exec "$@"
