#!/usr/bin/env bash
# Deploy the current local main branch to the Oracle server.
# Run FROM YOUR MAC, inside app/:  bash deploy/deploy.sh
#
# Strategy (server has only 500MB RAM, so never build there):
#   1. next build locally (standalone output)
#   2. rsync the self-contained bundle to the server
#   3. run prisma migrations from the Mac through an SSH tunnel
#   4. restart the systemd service and health-check
set -euo pipefail

SERVER=opc@140.245.206.147
APP_DIR=/opt/payable
cd "$(dirname "$0")/.."

echo "==> Checking branch"
BRANCH=$(git rev-parse --abbrev-ref HEAD)
if [ "$BRANCH" != "main" ]; then
  echo "You are on '$BRANCH', not main. Aborting." >&2
  exit 1
fi
if [ -n "$(git status --porcelain)" ]; then
  echo "WARNING: uncommitted changes will be included in this deploy."
fi

echo "==> Building (standalone)"
rm -rf .next/standalone
npm run build

if [ ! -f .next/standalone/server.js ]; then
  echo "No .next/standalone/server.js — is output:'standalone' set in next.config.ts?" >&2
  exit 1
fi

echo "==> Assembling bundle"
# standalone needs static assets + public folder alongside server.js
rsync -a --delete .next/static/ .next/standalone/.next/static/
rsync -a --delete public/ .next/standalone/public/
# prisma schema+migrations ship too (handy for debugging on the server)
rsync -a --delete prisma/ .next/standalone/prisma/

echo "==> Syncing to server"
ssh "$SERVER" "mkdir -p $APP_DIR/current"
rsync -az --delete .next/standalone/ "$SERVER:$APP_DIR/current/"

echo "==> Ensuring GEMINI_API_KEY on server"
GEMINI_KEY=$(grep -h '^GEMINI_API_KEY=' .env.local .env 2>/dev/null | head -1 | cut -d= -f2-)
if [ -n "${GEMINI_KEY:-}" ]; then
  ssh "$SERVER" "grep -q '^GEMINI_API_KEY=' $APP_DIR/.env || echo 'GEMINI_API_KEY=$GEMINI_KEY' >> $APP_DIR/.env"
fi

echo "==> Running migrations (via SSH tunnel)"
REMOTE_URL=$(ssh "$SERVER" "grep '^DATABASE_URL=' $APP_DIR/.env | cut -d= -f2-")
if [ -z "$REMOTE_URL" ]; then
  echo "No DATABASE_URL on server — run deploy/server-setup.sh there first." >&2
  exit 1
fi
TUNNEL_URL=$(echo "$REMOTE_URL" | sed 's#@127.0.0.1:5432/#@127.0.0.1:15432/#')
ssh -f -o ExitOnForwardFailure=yes -L 15432:127.0.0.1:5432 "$SERVER" sleep 60
DATABASE_URL="$TUNNEL_URL" npx prisma migrate deploy

echo "==> Restarting service"
ssh "$SERVER" "sudo systemctl restart payable"

echo "==> Health check"
sleep 3
for i in 1 2 3 4 5; do
  CODE=$(ssh "$SERVER" "curl -s -o /dev/null -w '%{http_code}' --max-time 10 http://127.0.0.1:3000/" || echo 000)
  [ "$CODE" != "000" ] && [ "$CODE" != "502" ] && break
  sleep 3
done
echo "App responded with HTTP $CODE on the server."
ssh "$SERVER" "sudo systemctl --no-pager -l status payable | head -12"

echo
echo "Deployed $(git rev-parse --short HEAD) ($BRANCH)."
echo "Public URL: http://140.245.206.147/  (requires OCI ingress rule for TCP 80)"
