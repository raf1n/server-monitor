#!/usr/bin/env bash
# Installs the agent in each supported way on a real Linux machine with systemd, Docker and PM2,
# and checks what the dashboard receives. Changes the machine it runs on: meant for CI.
# Started by smoke-test.sh, which provides BASE and TOKEN.
set -euo pipefail
[[ "${CI:-}" == true ]] || { echo "This changes the system, so it only runs in CI"; exit 1; }

ME="$(id -un)"
WORK="$(mktemp -d)"
fail() { echo "FAILED: $1"; exit 1; }
step() { echo; echo "== $1"; }
install() { curl -fsSL "$BASE/install.sh" | "${AS[@]}" bash -s -- "$@" 2>&1 | tee "$WORK/out"; }
said() { grep -q -- "$1" "$WORK/out" || fail "expected the installer to say: $1"; }

# Waits until the dashboard's latest report for a server satisfies a jq test.
expect() { # server, jq test
  for _ in $(seq 20); do
    curl -sf -H "Cookie: token=$TOKEN" "$BASE/api/servers/$1/metrics/latest" >"$WORK/latest" || true
    jq -e "$2" "$WORK/latest" >/dev/null 2>&1 && return
    sleep 1
  done
  jq '{containers, pm2: [.processes[]? | select(.source == "pm2")]}' "$WORK/latest" || true
  fail "$1: $2"
}
PM2_SEEN='[.processes[] | select(.source == "pm2") | .name] | index("shop") != null'
DOCKER_SEEN='([.containers[] | select(.name == "up" and .state == "running" and .memoryUsage > 0)] | length == 1)
  and ([.containers[] | select(.name == "down" and .state == "exited")] | length == 1)'

step "Prepare PM2 and Docker"
npm install --silent --global pm2@5
echo 'setInterval(() => console.log("for sale, password=hunter2"), 1000)' >"$WORK/shop.js"
pm2 start "$WORK/shop.js" --name shop >/dev/null
docker run -d --name up redis:7-alpine >/dev/null
UP_ID="$(docker ps -q --filter name=^up$)"
docker run --name down redis:7-alpine sh -c 'exit 3' || true

step "Without root"
AS=(env)
install --api-key "$AGENT_API_KEY" --server-id user-mode --interval 2000
said "Running as $ME"
expect user-mode "$PM2_SEEN"
expect user-mode "$DOCKER_SEEN"
XDG_RUNTIME_DIR="/run/user/$(id -u)" systemctl --user is-active server-monitor-agent

step "Update, keeping the settings"
install
said 'Report from "user-mode" accepted'
install --uninstall
[[ ! -e "$HOME/.server-monitor-agent" ]] || fail "files left behind"

step "Logs, only when allowed"
KEY="$(curl -sf -X POST "$BASE/api/api-keys" -H "Cookie: token=$TOKEN" -H 'Content-Type: application/json' -d '{"serverId":"log-mode"}' | jq -r .key)"
expect_log() { # source, id, jq test
  for _ in $(seq 20); do
    curl -sf -X POST "$BASE/api/servers/log-mode/logs" -H "Cookie: token=$TOKEN" -H 'Content-Type: application/json' \
      -d "{\"source\":\"$1\",\"id\":\"$2\"}" >"$WORK/log" || true
    jq -e "$3" "$WORK/log" >/dev/null 2>&1 && return
    sleep 1
  done
  cat "$WORK/log"
  fail "log of $2: $3"
}
install --api-key "$KEY" --server-id log-mode --interval 2000
expect_log pm2 pm2-shop-0 '.reply.status == "not_allowed"'
install --allow-logs
expect_log pm2 pm2-shop-0 '.reply.lines | any(.text == "for sale, password=***")'
expect_log docker "$UP_ID" '.reply.lines | any(.text | contains("Ready to accept connections"))'
install --uninstall

step "Without root or a user systemd, under PM2"
AS=(env XDG_RUNTIME_DIR=/nonexistent)
install --api-key "$AGENT_API_KEY" --server-id pm2-mode --interval 2000
said "Running under your PM2"
expect pm2-mode "$PM2_SEEN"
install --uninstall
pm2 jlist | grep -q '"name":"server-monitor-agent"' && fail "still in PM2"

step "A user with no access to PM2 or Docker is told so"
sudo useradd --create-home stranger
AS=(sudo -u stranger -H)
install --api-key "$AGENT_API_KEY" --server-id stranger
said "another user's PM2"
said "not in the docker group"
install --uninstall

step "A wrong key is reported and nothing is started"
AS=(env)
install --api-key wrong --server-id nope && fail "accepted a wrong key"
said "401"
said "The agent was not started"
install --uninstall

step "With sudo, running as the PM2 user"
AS=(sudo)
install --api-key "$AGENT_API_KEY" --server-id system-mode --interval 2000
said "Running as $ME"
expect system-mode "$PM2_SEEN"
expect system-mode "$DOCKER_SEEN"
[[ "$(systemctl show -p User --value server-monitor-agent)" == "$ME" ]] || fail "wrong user"
AS=(env)
install --api-key "$AGENT_API_KEY" && fail "installed twice"
said "already installed here with sudo"
AS=(sudo)
install --uninstall
systemctl is-active server-monitor-agent && fail "still running"

step "On a machine without Node.js"
docker run --rm --network host -e BASE="$BASE" -e KEY="$AGENT_API_KEY" ubuntu:24.04 bash -euc '
  apt-get -qq update >/dev/null && apt-get -qq install -y curl >/dev/null 2>&1
  curl -fsSL "$BASE/install.sh" | bash -s -- --api-key "$KEY" --server-id no-node
  cd /opt/server-monitor-agent && ./node agent.js --check'

echo; echo "Agent installation test passed"
