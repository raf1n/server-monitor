#!/usr/bin/env bash
# Boots the built backend against real TimescaleDB and Redis, sends one report,
# and reads it back. Configured by the backend's own environment variables.
# A command given as arguments runs afterwards, while the backend is still up.
set -euo pipefail

BASE="http://localhost:${PORT:-3300}"
WORK="$(mktemp -d)"

fail() {
  echo "FAILED: $1"
  cat "$WORK/backend.log"
  exit 1
}

node apps/backend/dist/main.js >"$WORK/backend.log" 2>&1 &
trap 'kill %1 2>/dev/null || true' EXIT

for _ in $(seq 30); do
  curl -sf "$BASE/health" >/dev/null && break
  sleep 1
done
curl -sf "$BASE/health" >/dev/null || fail "backend is not healthy"
grep -q "TimescaleDB hypertables configured" "$WORK/backend.log" || fail "TimescaleDB setup"
grep -q "Compression setup skipped" "$WORK/backend.log" && fail "compression setup"

curl -sf -X POST "$BASE/ingest" -H "x-api-key: $AGENT_API_KEY" -H 'Content-Type: application/json' \
  -d '{"serverId":"smoke","intervalMs":10000,"cpu":42,"memory":10,"disk":10,"ports":[{"localPort":8080}]}' \
  >/dev/null || fail "report was not accepted"

curl -sf -c "$WORK/cookies" -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' \
  -d "{\"username\":\"admin\",\"password\":\"$ADMIN_PASSWORD\"}" >/dev/null || fail "login"
TOKEN="$(awk '$6 == "token" { print $7 }' "$WORK/cookies")"
get() { curl -sf -H "Cookie: token=$TOKEN" "$BASE/api/servers/smoke/$1"; }

for _ in $(seq 10); do
  get metrics/latest | grep -q '"cpu":42' && break
  sleep 1
done
get metrics/latest | grep -q '"localPort":8080' || fail "latest report"
get 'metrics?range=7d' | grep -q '"cpu":42' || fail "7-day chart"

# Compression normally starts after a day. Force it, then check that reading and adding still work.
db() { PGPASSWORD="$DB_PASSWORD" psql -h "${DB_HOST:-localhost}" -U "${DB_USER:-postgres}" -d "${DB_NAME:-server_monitor}" -Atc "$1"; }
[[ "$(db "SELECT count(*) FROM timescaledb_information.jobs WHERE proc_name IN ('policy_compression', 'policy_retention')")" == 2 ]] || fail "database policies"
db "SELECT compress_chunk(c) FROM show_chunks('metric_snapshots') c" >/dev/null || fail "compression"
get metrics/latest | grep -q '"localPort":8080' || fail "latest report after compression"
curl -sf -X POST "$BASE/ingest" -H "x-api-key: $AGENT_API_KEY" -H 'Content-Type: application/json' \
  -d '{"serverId":"smoke","intervalMs":10000,"cpu":43,"memory":10,"disk":10}' >/dev/null
for _ in $(seq 10); do
  get metrics/latest | grep -q '"cpu":43' && break
  sleep 1
done
get metrics/latest | grep -q '"cpu":43' || fail "new report after compression"

curl -sf -X POST "$BASE/api/site-checks" -H "Cookie: token=$TOKEN" -H 'Content-Type: application/json' \
  -d '{"url":"https://github.com"}' | grep -q '"status":"up".*"certExpiresAt":"20' || fail "website check"
# Another site can make a logged-in browser send its cookie. That must not be enough.
status() { curl -s -o /dev/null -w '%{http_code}' -H "Cookie: token=$TOKEN" "$@"; }
[[ "$(status -X POST "$BASE/api/api-keys" -H 'Origin: https://other.example' -H 'Content-Type: application/json' -d '{"serverId":"a"}')" == 403 ]] || fail "request from another site"
[[ "$(status -X POST "$BASE/api/api-keys" -d 'serverId=a')" == 400 ]] || fail "web form"

KEY="$(curl -sf -X POST "$BASE/api/api-keys" -H "Cookie: token=$TOKEN" -H 'Content-Type: application/json' \
  -d '{"serverId":"key-a"}' | sed -n 's/.*"key":"\([^"]*\)".*/\1/p')"
report_as() { curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/ingest" -H "x-api-key: $KEY" -H 'Content-Type: application/json' -d "{\"serverId\":\"$1\"}"; }
[[ "$(report_as key-a)" == 202 ]] || fail "report with a server's own key"

view_log() { curl -sf -X POST "$BASE/api/servers/$1/logs" -H "Cookie: token=$TOKEN" -H 'Content-Type: application/json' -d '{"source":"pm2","id":"pm2-shop-0"}'; }
send_log() { curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/ingest/logs" -H "x-api-key: $1" -H 'Content-Type: application/json' \
  -d '{"serverId":"key-a","source":"pm2","id":"pm2-shop-0","status":"ok","lines":[{"stream":"out","text":"hello log"}]}'; }
view_log key-a | grep -q '"reply":null' || fail "a log before the agent answered"
[[ "$(send_log "$AGENT_API_KEY")" == 403 ]] || fail "log sent with the master key"
[[ "$(send_log "$KEY")" == 202 ]] || fail "log sent with the server's own key"
view_log key-a | grep -q 'hello log' || fail "the log was not passed on"
[[ "$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/api/servers/key-a/logs" -H 'Content-Type: application/json' -d '{"source":"pm2","id":"x"}')" == 401 ]] || fail "log without login"

[[ "$(report_as smoke)" == 401 ]] || fail "report with another server's key"

[[ "$(status -X PATCH "$BASE/api/servers/smoke" -H 'Content-Type: application/json' -d '{"label":"Shop","disabled":true}')" == 200 ]] || fail "label and disable"
servers() { curl -sf -H "Cookie: token=$TOKEN" "$BASE/api/servers"; }
servers | grep -q '"name":"Shop","label":"Shop","disabled":true' || fail "label and disabled state"
# Its rows are partly compressed by now.
[[ "$(status -X DELETE "$BASE/api/servers/smoke")" == 204 ]] || fail "delete a server"
servers | grep -q '"id":"smoke"' && fail "deleted server is still listed"
[[ "$(db "SELECT count(*) FROM metric_snapshots WHERE \"serverId\" = 'smoke'")" == 0 ]] || fail "metrics of a deleted server"
for _ in $(seq 10); do
  servers | grep -q '"id":"key-a"' && break
  sleep 1
done
[[ "$(status -X DELETE "$BASE/api/servers/key-a")" == 204 ]] || fail "delete a server with a key"
[[ "$(report_as key-a)" == 401 ]] || fail "key of a deleted server"

# Sessions end at once on logout and password change. Three logins in total: the limit is 5 a minute.
login() { curl -sf -o /dev/null -c - -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' \
  -d "{\"username\":\"admin\",\"password\":\"$ADMIN_PASSWORD\"}" | awk '$6 == "token" { print $7 }'; }
as() { curl -s -o /dev/null -w '%{http_code}' -H "Cookie: token=$1" "$BASE/api/users/me"; }
change_password() { status -X PATCH "$BASE/api/users/me" -H 'Content-Type: application/json' -d "{\"currentPassword\":\"$1\",\"newPassword\":\"$2\"}"; }
PHONE="$(login)"
TABLET="$(login)"
[[ "$(as "$PHONE")" == 200 && "$(as "$TABLET")" == 200 ]] || fail "several sessions"
curl -sf -X POST "$BASE/api/auth/logout" -H "Cookie: token=$PHONE" >/dev/null || fail "logout"
[[ "$(as "$PHONE")" == 401 ]] || fail "session still works after logout"
[[ "$(as "$TABLET")" == 200 ]] || fail "logout ended another session"
[[ "$(change_password "$ADMIN_PASSWORD" 'Smoke-test-1!')" == 200 ]] || fail "password change"
[[ "$(as "$TABLET")" == 401 ]] || fail "other session still works after a password change"
[[ "$(as "$TOKEN")" == 200 ]] || fail "password change ended its own session"
[[ "$(change_password 'Smoke-test-1!' 'Smoke-test-2!')" == 200 ]] || fail "second password change"
BASE="$BASE" TOKEN="$TOKEN" node "$(dirname "$0")/report-test.mjs" || fail "reports"
echo "Smoke test passed"

if [[ $# -gt 0 ]]; then
  BASE="$BASE" TOKEN="$TOKEN" "$@"
fi
