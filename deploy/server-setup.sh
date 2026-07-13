#!/usr/bin/env bash
# One-time bootstrap for a fresh Oracle Linux 9 server (OCI free tier friendly).
# Run ON THE SERVER as opc:  bash server-setup.sh
# Idempotent: safe to re-run.
set -euo pipefail

APP_DIR=/opt/payable
DB_NAME=payable
DB_USER=payable
ENV_FILE=$APP_DIR/.env

echo "==> [1/8] Swap first (dnf gets OOM-killed on 500MB without it)"
if [ "$(free -m | awk '/^Swap:/{print $2}')" -lt 1500 ]; then
  sudo fallocate -l 2G /swapfile2 || sudo dd if=/dev/zero of=/swapfile2 bs=1M count=2048
  sudo chmod 600 /swapfile2
  sudo mkswap /swapfile2
  sudo swapon /swapfile2
  grep -q '/swapfile2' /etc/fstab || echo '/swapfile2 none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
fi

echo "==> [2/8] Disable PCP performance loggers (eat RAM/CPU on this tiny box)"
sudo systemctl disable --now pmlogger pmie pmcd pmproxy 2>/dev/null || true
# dnf-makecache balloons to 3GB parsing all OCI repos and OOM-thrashes the box
sudo systemctl disable --now dnf-makecache.timer 2>/dev/null || true

# dnf needs ~400MB; free up RAM while we install, restore at the end
echo "==> Pausing OCI cloud agents during install (restored at the end)"
sudo sysctl -q vm.swappiness=100
echo 'vm.swappiness=80' | sudo tee /etc/sysctl.d/90-payable.conf >/dev/null
sudo systemctl stop oracle-cloud-agent oracle-cloud-agent-updater tuned 2>/dev/null || true
restore_agents() { sudo systemctl start oracle-cloud-agent oracle-cloud-agent-updater tuned 2>/dev/null || true; }
trap restore_agents EXIT

echo "==> Base packages"
DNF="sudo dnf -y --disablerepo=* --enablerepo=ol9_baseos_latest,ol9_appstream --setopt=install_weak_deps=False"
$DNF install git rsync policycoreutils-python-utils >/dev/null

echo "==> [3/8] Node.js 22"
if ! command -v node >/dev/null; then
  $DNF module install nodejs:22/common >/dev/null 2>&1 \
    || { $DNF module reset nodejs >/dev/null; $DNF module install nodejs:20/common >/dev/null; }
fi
node -v

echo "==> [4/8] PostgreSQL"
if ! command -v psql >/dev/null; then
  $DNF module install postgresql:16/server >/dev/null 2>&1 \
    || { $DNF module reset postgresql >/dev/null; $DNF module install postgresql:15/server >/dev/null; }
  sudo postgresql-setup --initdb
  # Password auth for local TCP connections
  PGHBA=$(sudo -u postgres psql -Atc 'show hba_file' 2>/dev/null || echo /var/lib/pgsql/data/pg_hba.conf)
  sudo sed -i -E 's/^(host +all +all +127.0.0.1\/32 +)\S+/\1scram-sha-256/; s/^(host +all +all +::1\/128 +)\S+/\1scram-sha-256/' "$PGHBA"
  sudo systemctl enable --now postgresql
fi
sudo systemctl is-active postgresql >/dev/null || sudo systemctl start postgresql

echo "==> [5/8] Database + app user"
sudo mkdir -p "$APP_DIR/current" && sudo chown -R opc:opc "$APP_DIR"
if [ -f "$ENV_FILE" ] && grep -q '^DATABASE_URL=' "$ENV_FILE"; then
  echo "    DATABASE_URL already configured, keeping it"
else
  DB_PASS=$(openssl rand -hex 24)
  sudo -u postgres psql -Atc "SELECT 1 FROM pg_roles WHERE rolname='$DB_USER'" | grep -q 1 \
    || sudo -u postgres psql -c "CREATE ROLE $DB_USER LOGIN PASSWORD '$DB_PASS'"
  sudo -u postgres psql -Atc "SELECT 1 FROM pg_database WHERE datname='$DB_NAME'" | grep -q 1 \
    || sudo -u postgres createdb -O "$DB_USER" "$DB_NAME"
  # In case the role pre-existed with an unknown password, reset it
  sudo -u postgres psql -c "ALTER ROLE $DB_USER PASSWORD '$DB_PASS'" >/dev/null
  touch "$ENV_FILE" && chmod 600 "$ENV_FILE"
  sed -i '/^DATABASE_URL=/d' "$ENV_FILE"
  echo "DATABASE_URL=postgresql://$DB_USER:$DB_PASS@127.0.0.1:5432/$DB_NAME" >> "$ENV_FILE"
fi

echo "==> [6/8] systemd service"
sudo tee /etc/systemd/system/payable.service >/dev/null <<UNIT
[Unit]
Description=Payable (Next.js)
After=network.target postgresql.service

[Service]
User=opc
WorkingDirectory=$APP_DIR/current
EnvironmentFile=$ENV_FILE
Environment=NODE_ENV=production PORT=3000 HOSTNAME=127.0.0.1
ExecStart=/usr/bin/node server.js
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
UNIT
sudo systemctl daemon-reload
sudo systemctl enable payable >/dev/null

echo "==> [7/8] nginx reverse proxy on :80"
$DNF install nginx >/dev/null
sudo tee /etc/nginx/conf.d/payable.conf >/dev/null <<'NGINX'
server {
    listen 80 default_server;
    server_name _;
    client_max_body_size 25m;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 300s;
    }
}
NGINX
sudo rm -f /etc/nginx/conf.d/default.conf 2>/dev/null || true
# Allow nginx to talk to the app port under SELinux
sudo setsebool -P httpd_can_network_connect 1
sudo systemctl enable --now nginx
sudo systemctl reload nginx

echo "==> [8/8] firewall"
sudo firewall-cmd --permanent --add-service=http >/dev/null
sudo firewall-cmd --reload >/dev/null

echo
echo "Server setup complete."
echo "NOTE: also ensure the OCI Security List / NSG allows ingress TCP 80 to this instance."
echo "Next: run deploy/deploy.sh from your Mac."
