#!/usr/bin/env bash
# Installs, updates or removes the Server Monitor agent.
#
# Run it as the user whose PM2 apps you want to see. No root needed: it installs into your home
# folder and runs as you. With sudo it installs a system service instead.
set -euo pipefail

NAME="server-monitor-agent"
LEGACY_CONFIG="/etc/server-monitor/agent.env"
SYSTEM_UNIT="/etc/systemd/system/${NAME}.service"
SYSTEM_DIR="/opt/${NAME}"
MIN_NODE=18

API_KEY="${API_KEY:-}"
API_URL="${API_URL:-}"
SERVER_ID="${SERVER_ID:-}"
INTERVAL_MS="${INTERVAL_MS:-}"
AGENT_URL="${AGENT_URL:-}"
# Only from the option or the saved settings, never from a variable that happens to be set.
ALLOW_LOGS=""
RUN_USER=""
UNINSTALL=false
INTERACTIVE=true

ok()    { printf '\033[32m✓\033[0m %s\n' "$*"; }
warn()  { printf '\033[33m!\033[0m %s\n' "$*"; }
fatal() { printf '\033[31m✗\033[0m %s\n' "$*" >&2; exit 1; }

usage() {
  cat <<EOF
Usage: bash install.sh --api-key KEY [options]

  --api-key KEY       Key from the dashboard's API Keys page
  --server-id ID      Name of this server in the dashboard (default: srv-<hostname>)
  --api-url URL       Dashboard address (default: where this script came from)
  --interval MS       Time between reports (default: 10000)
  --user NAME         With sudo only: the user to run as (default: the one running PM2)
  --monitor-all-pm2   Same as --user root: sees every user's PM2 apps
  --allow-logs        Let dashboard admins read the logs of PM2 apps and containers
  --no-logs           Turn that off again (default)
  --non-interactive   Never ask for the API key
  --uninstall         Remove the agent

Run it again to update. Settings you do not pass are kept.
EOF
  exit 0
}

parse_args() {
  while [[ $# -gt 0 ]]; do
    case "$1" in
      --monitor-all-pm2) RUN_USER=root; shift; continue ;;
      --allow-logs)      ALLOW_LOGS=true; shift; continue ;;
      --no-logs)         ALLOW_LOGS=false; shift; continue ;;
      --non-interactive) INTERACTIVE=false; shift; continue ;;
      --uninstall)       UNINSTALL=true; shift; continue ;;
      --help|-h)         usage ;;
    esac
    [[ $# -ge 2 ]] || fatal "Unknown option or missing value: $1 (see --help)"
    case "$1" in
      --api-key)   API_KEY="$2" ;;
      --server-id) SERVER_ID="$2" ;;
      --api-url)   API_URL="$2" ;;
      --interval)  INTERVAL_MS="$2" ;;
      --agent-url) AGENT_URL="$2" ;;
      --user)      RUN_USER="$2" ;;
      *)           fatal "Unknown option: $1 (see --help)" ;;
    esac
    shift 2
  done
}

is_root() { [[ "$(id -u)" -eq 0 ]]; }

# Prints "pid user" for each PM2 daemon running directly on this machine.
pm2_daemons() {
  local pid uid _
  ps -eo pid=,uid=,args= | grep -E ' PM2 v[^ ]+: God Daemon' |
    while read -r pid uid _; do
      grep -qE 'docker|containerd|kubepods|libpod' "/proc/${pid}/cgroup" 2>/dev/null && continue
      echo "${pid} $(id -nu "${uid}")"
    done || true
}

# With sudo: run as the user who runs PM2, because PM2 only answers its own user and root.
choose_run_user() {
  local users
  if ! is_root; then
    [[ -z "${RUN_USER}" ]] || fatal "--user and --monitor-all-pm2 need sudo"
    RUN_USER="$(id -un)"
    return
  fi
  if [[ -n "${RUN_USER}" ]]; then
    id "${RUN_USER}" >/dev/null 2>&1 || fatal "There is no user called ${RUN_USER}"
    return
  fi
  users="$(pm2_daemons | awk '{ print $2 }' | sort -u)"
  if [[ "$(wc -w <<<"${users}")" -gt 1 ]]; then
    RUN_USER="$(head -n 1 <<<"${users}")"
    warn "Several users run PM2: $(xargs <<<"${users}"). Only ${RUN_USER}'s apps will be visible."
    warn "Use --user NAME to choose another, or --user root to see them all."
  elif [[ -n "${users}" ]]; then
    RUN_USER="${users}"
  else
    RUN_USER="server-monitor"
    id "${RUN_USER}" >/dev/null 2>&1 ||
      useradd --system --no-create-home --shell /usr/sbin/nologin "${RUN_USER}"
  fi
}

as_run_user() {
  if [[ "$(id -un)" == "${RUN_USER}" ]]; then "$@"; else runuser -u "${RUN_USER}" -- "$@"; fi
}

node_works() {
  [[ -n "$1" ]] && as_run_user "$1" -e \
    "process.exit(parseInt(process.versions.node) < ${MIN_NODE} ? 1 : 0)" </dev/null 2>/dev/null
}

download() { # url file
  if command -v curl >/dev/null; then curl -fsSL -o "$2" "$1"; else wget -qO "$2" "$1"; fi
}

download_node() {
  local arch base sum file tmp
  case "$(uname -s)-$(uname -m)" in
    Linux-x86_64)  arch=x64 ;;
    Linux-aarch64) arch=arm64 ;;
    *) fatal "Node.js ${MIN_NODE} or newer is needed. Install it, then run this again." ;;
  esac
  echo "Node.js ${MIN_NODE}+ was not found, downloading a private copy from nodejs.org ..."
  base="https://nodejs.org/dist/latest-v22.x"
  tmp="$(mktemp -d)"
  download "${base}/SHASUMS256.txt" "${tmp}/sums" || fatal "Could not download Node.js"
  read -r sum file < <(grep "linux-${arch}.tar.gz\$" "${tmp}/sums")
  download "${base}/${file}" "${tmp}/${file}" || fatal "Could not download Node.js"
  (cd "${tmp}" && echo "${sum}  ${file}" | sha256sum -c - >/dev/null) ||
    fatal "The Node.js download is damaged"
  tar -xzf "${tmp}/${file}" -C "${tmp}" --strip-components=1
  mv "${tmp}/bin/node" "${DIR}/node"
  rm -rf "${tmp}"
}

# Sets NODE to a Node.js that the chosen user can run.
find_node() {
  local pid sudo_home=""
  if [[ -n "${SUDO_USER:-}" ]]; then sudo_home="$(getent passwd "${SUDO_USER}" | cut -d: -f6)"; fi
  pid="$(pm2_daemons | awk -v u="${RUN_USER}" '$2 == u { print $1; exit }')"
  while read -r NODE; do
    node_works "${NODE}" && return
  done <<EOF
$(command -v node || true)
/usr/local/bin/node
/usr/bin/node
${DIR}/node
$(readlink "/proc/${pid:-none}/exe" 2>/dev/null || true)
$(ls -d "${HOME}"/.nvm/versions/node/*/bin/node "${sudo_home}"/.nvm/versions/node/*/bin/node 2>/dev/null | sort -rV)
EOF
  download_node
  NODE="${DIR}/node"
  node_works "${NODE}" || fatal "The downloaded Node.js does not run here. Install Node.js ${MIN_NODE}+ yourself."
}

saved() { # setting
  local file
  for file in "${CONFIG}" "${LEGACY_CONFIG}"; do
    if [[ -r "${file}" ]]; then
      sed -n "s/^$1=//p" "${file}" | tr -d "'" | head -n 1
      return
    fi
  done
}

load_settings() {
  local from="__BACKEND_URL__" value
  API_KEY="${API_KEY:-$(saved API_KEY)}"
  API_URL="${API_URL:-$(saved API_URL)}"
  SERVER_ID="${SERVER_ID:-$(saved SERVER_ID)}"
  INTERVAL_MS="${INTERVAL_MS:-$(saved INTERVAL_MS)}"
  ALLOW_LOGS="${ALLOW_LOGS:-$(saved ALLOW_LOGS)}"
  if [[ "${ALLOW_LOGS}" != true ]]; then ALLOW_LOGS=false; fi

  # The backend fills in its own address when it serves this script.
  [[ -n "${API_URL}" || "${from}" == __* ]] || API_URL="${from}"
  API_URL="${API_URL%/}"
  SERVER_ID="${SERVER_ID:-srv-$(hostname | tr '[:upper:]' '[:lower:]')}"
  INTERVAL_MS="${INTERVAL_MS:-10000}"

  if [[ -z "${API_KEY}" && "${INTERACTIVE}" == true ]] && { : </dev/tty; } 2>/dev/null; then
    # From the terminal, because stdin is this script when it is piped into bash.
    read -r -s -p "API key (from the dashboard's API Keys page): " API_KEY </dev/tty
    echo
  fi
  [[ -n "${API_KEY}" ]] || fatal "An API key is needed. Create one on the dashboard's API Keys page, then add --api-key KEY"
  [[ -n "${API_URL}" ]] || fatal "The dashboard address is needed: add --api-url https://your-domain"
  [[ "${API_URL}" =~ ^(https://|http://(localhost|127\.0\.0\.1)(:|$)) ]] ||
    fatal "The dashboard address must start with https:// (got ${API_URL})"
  [[ "${INTERVAL_MS}" =~ ^[1-9][0-9]*$ ]] || fatal "--interval must be a number of milliseconds"
  for value in "${API_KEY}" "${API_URL}" "${SERVER_ID}"; do
    [[ "${value}" != *[\'$'\n']* ]] || fatal "Settings cannot contain quotes or line breaks"
  done
}

write_files() {
  local tmp="${DIR}/agent.js.new"
  download "${AGENT_URL:-${API_URL}/agent.js}" "${tmp}" ||
    fatal "Could not download the agent from ${AGENT_URL:-${API_URL}/agent.js}"
  head -n 1 "${tmp}" | grep -q '^#!.*node' ||
    fatal "${API_URL}/agent.js is not the agent. Check that nginx forwards /agent.js to the backend."
  mv "${tmp}" "${DIR}/agent.js"

  (umask 077 && cat >"${CONFIG}") <<EOF
SERVER_ID='${SERVER_ID}'
API_URL='${API_URL}'
API_KEY='${API_KEY}'
INTERVAL_MS='${INTERVAL_MS}'
ALLOW_LOGS='${ALLOW_LOGS}'
EOF
  if is_root; then chown -R "${RUN_USER}:" "${DIR}"; fi
}

unit() { # extra [Service] lines, install target
  cat <<EOF
[Unit]
Description=Server Monitor Agent
After=network-online.target

[Service]
$1
WorkingDirectory=${DIR}
ExecStart="${NODE}" "${DIR}/agent.js"
Restart=always
RestartSec=10

[Install]
WantedBy=$2
EOF
}

# Without this, variables from the user's shell would win over agent.env.
clean_env() { env -u API_KEY -u API_URL -u SERVER_ID -u INTERVAL_MS -u ALLOW_LOGS "$@"; }

check_failed() { fatal "The agent was not started. Fix the problem above, then run this again."; }

start_system_service() {
  local docker=()
  # Access to Docker for this service only. The user is not added to the docker group.
  if getent group docker >/dev/null; then docker=(SupplementaryGroups=docker); fi

  systemd-run --quiet --wait --pipe --collect -p "User=${RUN_USER}" ${docker[@]+-p "${docker[@]}"} \
    -p "WorkingDirectory=${DIR}" "${NODE}" "${DIR}/agent.js" --check </dev/null || check_failed
  unit "User=${RUN_USER}"$'\n'"${docker[*]-}" multi-user.target >"${SYSTEM_UNIT}"
  systemctl daemon-reload
  systemctl enable --quiet "${NAME}"
  systemctl restart "${NAME}"
  ok "Running as ${RUN_USER}, and starts again after a reboot"
  echo "  Logs: journalctl -u ${NAME} -f"
}

# A user service only survives logout and reboot when "linger" is allowed for the user.
# Allowing it also starts the user's systemd if they have no login session.
user_services_work() {
  command -v loginctl >/dev/null || return 1
  export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
  loginctl --no-ask-password enable-linger >/dev/null 2>&1 || true
  [[ "$(loginctl show-user "$(id -un)" --property=Linger 2>/dev/null)" == "Linger=yes" ]] || return 1
  for _ in 1 2 3 4 5; do
    systemctl --user show-environment >/dev/null 2>&1 && return
    sleep 1
  done
  return 1
}

start_as_user() {
  local units="${HOME}/.config/systemd/user"
  (cd "${DIR}" && clean_env "${NODE}" agent.js --check) || check_failed

  if user_services_work; then
    mkdir -p "${units}"
    unit "" default.target >"${units}/${NAME}.service"
    systemctl --user daemon-reload
    systemctl --user enable --quiet "${NAME}"
    systemctl --user restart "${NAME}"
    ok "Running as ${RUN_USER}, and starts again after a reboot"
    echo "  Logs: journalctl --user -u ${NAME} -f"
  elif command -v pm2 >/dev/null; then
    pm2 delete "${NAME}" >/dev/null 2>&1 || true
    (cd "${DIR}" && clean_env pm2 start agent.js --name "${NAME}" --interpreter "${NODE}" >/dev/null)
    pm2 save >/dev/null
    ok "Running under your PM2 as ${NAME}"
    echo "  Logs: pm2 logs ${NAME}"
    echo "  To start again after a reboot, PM2 itself must: see 'pm2 startup'"
  else
    warn "Installed, but nothing here can keep it running (no systemd for your user, no PM2)."
    echo "  Start it yourself with: ${NODE} ${DIR}/agent.js"
  fi
}

uninstall() {
  if is_root; then
    systemctl disable --now "${NAME}" 2>/dev/null || true
    rm -f "${SYSTEM_UNIT}" "${LEGACY_CONFIG}"
    systemctl daemon-reload 2>/dev/null || true
    if id server-monitor >/dev/null 2>&1; then userdel server-monitor || true; fi
  else
    export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
    systemctl --user disable --now "${NAME}" 2>/dev/null || true
    rm -f "${HOME}/.config/systemd/user/${NAME}.service"
    if command -v pm2 >/dev/null && pm2 delete "${NAME}" >/dev/null 2>&1; then
      pm2 save --force >/dev/null
    fi
  fi
  rm -f "${DIR}/agent.js" "${DIR}/agent.env" "${DIR}/buffer.json" "${DIR}/node"
  rmdir "${DIR}" 2>/dev/null || true
  ok "Agent removed"
}

main() {
  parse_args "$@"
  if is_root; then DIR="${SYSTEM_DIR}"; else DIR="${HOME}/.${NAME}"; fi
  CONFIG="${DIR}/agent.env"

  if [[ "${UNINSTALL}" == true ]]; then
    uninstall
    return
  fi

  # Two agents would report the same server twice.
  if ! is_root && [[ -f "${SYSTEM_UNIT}" ]]; then
    fatal "An agent is already installed here with sudo. Run this with sudo to update it, or remove it first with sudo and --uninstall"
  fi

  load_settings
  choose_run_user
  mkdir -p "${DIR}"
  if is_root; then chmod 755 "${DIR}"; fi
  find_node
  ok "Node.js $(as_run_user "${NODE}" --version) (${NODE})"
  write_files

  if ! is_root; then
    start_as_user
  elif command -v systemd-run >/dev/null && [[ -d /run/systemd/system ]]; then
    start_system_service
  else
    warn "Installed, but there is no systemd here to keep it running."
    echo "  Start it yourself with: ${NODE} ${DIR}/agent.js"
  fi
}

# Last line, so that a download that stops halfway runs nothing.
main "$@"
