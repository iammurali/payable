#!/usr/bin/env bash
# Stop the Payable service on the Oracle server.
# Run FROM YOUR MAC, inside app/:  bash deploy/stop.sh
set -euo pipefail

SERVER=opc@140.245.206.147

echo "==> Stopping service"
ssh "$SERVER" "sudo systemctl stop payable"

echo "==> Status"
ssh "$SERVER" "sudo systemctl --no-pager -l status payable | head -12" || true
