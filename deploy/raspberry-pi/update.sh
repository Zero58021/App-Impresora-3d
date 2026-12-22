#!/usr/bin/env bash
set -euo pipefail

LOCK_FILE="/tmp/kobra-s1-update.lock"
exec 9>"$LOCK_FILE"
if ! flock -n 9; then
  exit 0
fi

SCRIPT_PATH="$(readlink -f "${BASH_SOURCE[0]}" 2>/dev/null || echo "${BASH_SOURCE[0]}")"
SCRIPT_DIR="$(cd "$(dirname "$SCRIPT_PATH")" && pwd)"
APP_DIR="${KOBRA_APP_DIR:-$(cd "$SCRIPT_DIR/../.." && pwd)}"
FORCE=0
if [[ "${1:-}" == "--force" ]]; then
  FORCE=1
fi

cd "$APP_DIR"

if [[ -z "${KOBRA_BRANCH:-}" ]]; then
  BRANCH="$(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo "main")"
  if [[ "$BRANCH" == "HEAD" || -z "$BRANCH" ]]; then
    BRANCH="main"
  fi
else
  BRANCH="$KOBRA_BRANCH"
fi

if ! git fetch --quiet origin "$BRANCH"; then
  echo "[kobra-update] Sin acceso a origin/$BRANCH ahora mismo; se omite."
  exit 0
fi

LOCAL_HASH="$(git rev-parse HEAD)"
REMOTE_HASH="$(git rev-parse "origin/$BRANCH")"

if [[ "$FORCE" -eq 0 && "$LOCAL_HASH" == "$REMOTE_HASH" ]]; then
  exit 0
fi

echo "[kobra-update] Actualizando $BRANCH: ${LOCAL_HASH:0:7} -> ${REMOTE_HASH:0:7}"

DEPS_CHANGED=0
if ! git diff --quiet "$LOCAL_HASH" "$REMOTE_HASH" -- package.json package-lock.json; then
  DEPS_CHANGED=1
fi

git reset --hard "origin/$BRANCH"
chmod +x deploy/raspberry-pi/*.sh 2>/dev/null || true

if [[ "$DEPS_CHANGED" -eq 1 || "$FORCE" -eq 1 ]]; then
  echo "[kobra-update] Actualizando dependencias de produccion..."
  if [[ -f package-lock.json ]]; then
    NODE_OPTIONS="--max-old-space-size=128" npm ci --omit=dev --no-audit --no-fund --maxsockets=2 \
      || NODE_OPTIONS="--max-old-space-size=128" npm install --omit=dev --no-audit --no-fund --maxsockets=2
  else
    NODE_OPTIONS="--max-old-space-size=128" npm install --omit=dev --no-audit --no-fund --maxsockets=2
  fi
fi

echo "[kobra-update] Reiniciando kobra-s1.service..."
if [[ "$EUID" -eq 0 ]]; then
  systemctl restart kobra-s1.service
else
  sudo -n systemctl restart kobra-s1.service
fi

echo "[kobra-update] Listo (${REMOTE_HASH:0:7})."
