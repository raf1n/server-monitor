#!/usr/bin/env bash
# Installs the dashboard with deploy.sh on a real Linux machine, in both supported ways.
# Changes the machine it runs on: meant for CI.
set -euo pipefail
[[ "${CI:-}" == true ]] || { echo "This changes the system, so it only runs in CI"; exit 1; }

# Caddy signs certificates for .localhost names itself, so no real domain is needed.
DOMAIN=monitor.localhost
fail() { echo "FAILED: $1"; sudo docker compose logs --tail 15 || true; exit 1; }
step() { echo; echo "== $1"; }
deploy() { sudo bash deploy.sh "$@" 2>&1 | tee /tmp/deploy.out; }
said() { grep -q -- "$1" /tmp/deploy.out || fail "expected deploy.sh to say: $1"; }
env_value() { sudo sed -n "s/^$1='\(.*\)'/\1/p" .env; }

check_site() { # base URL
  local get=(curl -fsSk --resolve "$DOMAIN:443:127.0.0.1" --resolve "$DOMAIN:80:127.0.0.1")
  grep -q '<div id="root">' <<<"$("${get[@]}" "$1/")" || fail "dashboard page"
  grep -qi "^content-security-policy: default-src 'self'" <<<"$("${get[@]}" -I "$1/")" || fail "security headers"
  grep -q '<div id="root">' <<<"$("${get[@]}" "$1/servers")" || fail "page address inside the dashboard"
  grep -q '"status":"ok"' <<<"$("${get[@]}" "$1/health")" || fail "health"
  grep -q "https://$DOMAIN" <<<"$("${get[@]}" "$1/install.sh")" || fail "agent installer"
  grep -q '^#!.*node' <<<"$("${get[@]}" "$1/agent.js")" || fail "agent download"
  "${get[@]}" -X POST "$1/api/auth/login" -H 'Content-Type: application/json' \
    -d "{\"username\":\"admin\",\"password\":\"$(env_value ADMIN_PASSWORD)\"}" >/dev/null || fail "login"
  # 101 means the live connection was accepted.
  [[ "$(curl -sk --http1.1 --max-time 3 --resolve "$DOMAIN:443:127.0.0.1" --resolve "$DOMAIN:80:127.0.0.1" \
    -o /dev/null -w '%{http_code}' -H 'Connection: Upgrade' -H 'Upgrade: websocket' \
    -H 'Sec-WebSocket-Version: 13' -H 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==' \
    "$1/socket.io/?EIO=4&transport=websocket")" == 101 ]] || fail "live connection"
}

step "New install with HTTPS"
deploy --domain "$DOMAIN"
said "Password:"
check_site "https://$DOMAIN"
[[ "$(sudo stat -c %a .env)" == 600 ]] || fail ".env is readable by others"
[[ "$(sudo docker compose exec -T backend id -u)" != 0 ]] || fail "backend runs as root"

step "Update keeps settings and data"
before="$(sudo cat .env | sort)"
deploy
[[ "$(sudo cat .env | sort)" == "$before" ]] || fail "settings changed"
check_site "https://$DOMAIN"

step "Lost settings do not replace the database password"
sudo docker compose down
sudo mv .env /tmp/saved.env
deploy --domain "$DOMAIN" && fail "ran without the old settings"
said "Restore that file first"
sudo mv /tmp/saved.env .env

step "Upgrade of an older install that uses nginx"
sudo sed -i '/^\(COMPOSE_\|WEB_\|SITE_ADDRESS\|TRUSTED_PROXIES\)/d' .env
sudo mkdir -p /var/www/server-monitor-frontend
echo old | sudo tee /var/www/server-monitor-frontend/index.html >/dev/null
sudo systemctl start nginx
deploy
said "to http://127.0.0.1:8080"
grep -q '<div id="root">' /var/www/server-monitor-frontend/index.html || fail "old dashboard files not updated"
# The example from the documentation has to work as it is.
sed -n '/^```nginx/,/^```/p' DEPLOY.md | grep -v '^```' | sed "s/monitor.example.com/$DOMAIN/" |
  sudo tee /etc/nginx/conf.d/server-monitor.conf >/dev/null
sudo nginx -t && sudo systemctl reload nginx
# nginx finishes reloading in the background.
for _ in $(seq 10); do
  curl -s "http://$DOMAIN/health" | grep '"status":"ok"' && break
  sleep 1
done || { curl -si "http://$DOMAIN/" | head -n 20; fail "nginx does not pass requests on"; }
check_site "http://$DOMAIN"

echo; echo "Deploy test passed"
