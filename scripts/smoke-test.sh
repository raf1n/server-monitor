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
echo "Smoke test passed"

if [[ $# -gt 0 ]]; then
  BASE="$BASE" TOKEN="$TOKEN" "$@" || fail "$*"
fi
