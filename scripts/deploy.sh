#!/usr/bin/env bash
# Build and push the static site to your own server over rsync/SSH.
#
#   npm run deploy            # build, then sync everything
#   npm run deploy -- --data  # sync ONLY public/data (a data refresh, no rebuild)
#
# Config lives in .env:  DEPLOY_HOST=user@host   DEPLOY_PATH=/var/www/postcards
set -euo pipefail
cd "$(dirname "$0")/.."

[ -f .env ] && set -a && . ./.env && set +a

: "${DEPLOY_HOST:?Set DEPLOY_HOST in .env (e.g. user@yourhost.com)}"
: "${DEPLOY_PATH:?Set DEPLOY_PATH in .env (e.g. /var/www/postcards)}"

if [ "${1:-}" = "--data" ]; then
  echo "→ syncing data only to $DEPLOY_HOST:$DEPLOY_PATH/data/"
  rsync -avz --checksum public/data/ "$DEPLOY_HOST:$DEPLOY_PATH/data/"
  echo "✓ data updated — the map picks it up on the next page load."
  exit 0
fi

echo "→ building"
npm run build

echo "→ syncing to $DEPLOY_HOST:$DEPLOY_PATH"
# --delete removes files that no longer exist in dist/. Drop it if the target
# directory holds anything this project does not own.
rsync -avz --delete \
  --exclude ".well-known" \
  dist/ "$DEPLOY_HOST:$DEPLOY_PATH/"

echo "✓ deployed"
