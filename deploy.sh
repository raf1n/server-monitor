#!/usr/bin/env bash
# Installs or updates the Server Monitor dashboard on a Linux server.
#
#   curl -fsSL https://raw.githubusercontent.com/raf1n/server-monitor/main/deploy.sh |
#     sudo bash -s -- --domain monitor.example.com
#
# Run it again to update. Settings, passwords and data are kept.
set -euo pipefail

REPO_URL="${REPO_URL:-https://github.com/raf1n/server-monitor.git}"
INSTALL_DIR="${INSTALL_DIR:-/opt/server-monitor}"
FRONTEND_DIR="${FRONTEND_DIR:-/var/www/server-monitor-frontend}"
DOMAIN="${DOMAIN:-}"
ADMIN_PASSWORD="${ADMIN_PASSWORD:-}"
NEW_INSTALL=false

ok()    { printf '\033[32m✓\033[0m %s\n' "$*"; }
warn()  { printf '\033[33m!\033[0m %s\n' "$*"; }
fatal() { printf '\033[31m✗\033[0m %s\n' "$*" >&2; exit 1; }

usage() {
  cat <<EOF
Usage: sudo bash deploy.sh --domain monitor.example.com [options]

  --domain NAME           Address of the dashboard. Point it at this server first.
  --admin-password TEXT   First password of the "admin" user (default: a random one)
  --dir PATH              Where to install (default: /opt/server-monitor)

Run it again to update. Settings, passwords and data are kept.
EOF
  exit 0
}

parse_args() {
  while [[ $# -gt 0 ]]; do
    case "$1" in --help|-h) usage ;; esac
    [[ $# -ge 2 ]] || fatal "Unknown option or missing value: $1 (see --help)"
    case "$1" in
      --domain)         DOMAIN="$2" ;;
      --admin-password) ADMIN_PASSWORD="$2" ;;
      --dir)            INSTALL_DIR="$2" ;;
      *)                fatal "Unknown option: $1 (see --help)" ;;
    esac
    shift 2
  done
}

random() { head -c "$1" /dev/urandom | od -An -tx1 | tr -d ' \n'; }

install_tools() {
  if ! command -v docker >/dev/null; then
    echo "Installing Docker ..."
    curl -fsSL https://get.docker.com | sh >/dev/null
    systemctl enable --now docker
  fi
  docker compose version >/dev/null 2>&1 ||
    fatal "Docker is here, but without the compose plugin. See https://docs.docker.com/compose/install/linux/"
  if ! command -v git >/dev/null; then
    echo "Installing git ..."
    if command -v apt-get >/dev/null; then apt-get -qq update && apt-get -qq install -y git >/dev/null
    elif command -v dnf >/dev/null; then dnf -q install -y git
    else fatal "Install git, then run this again"; fi
  fi
}

# Run from inside a copy of the project, that copy is used.
get_code() {
  if [[ -f docker-compose.prod.yml ]]; then INSTALL_DIR="$(pwd)"; fi
  if [[ ! -e "${INSTALL_DIR}/docker-compose.prod.yml" ]]; then
    git clone --quiet "${REPO_URL}" "${INSTALL_DIR}"
    ok "Downloaded to ${INSTALL_DIR}"
  fi
  cd "${INSTALL_DIR}"

  # As the owner of the files, so that they stay theirs and their git access is used.
  local git=(git)
  if [[ "$(stat -c %u .)" -ne 0 ]]; then git=(runuser -u "$(stat -c %U .)" -- git); fi
  if "${git[@]}" rev-parse '@{upstream}' >/dev/null 2>&1; then
    "${git[@]}" pull --quiet --ff-only || fatal "Could not update the code in ${INSTALL_DIR}, see above"
    ok "Code is up to date"
  fi
}

setting() { # name
  [[ -f .env ]] || return 0
  sed -n "s/^$1=//p" .env | tail -n 1 | sed "s/^'\(.*\)'\$/\1/; s/^\"\(.*\)\"\$/\1/"
}
put() { # name value
  [[ "$2" != *[\'$'\n']* ]] || fatal "$1 cannot contain single quotes or line breaks"
  touch .env
  sed -i "/^$1=/d" .env
  if [[ -n "$(tail -c 1 .env)" ]]; then echo >>.env; fi
  echo "$1='$2'" >>.env
}
put_if_missing() { if [[ -z "$(setting "$1")" ]]; then put "$1" "$2"; fi; }

port_in_use() { [[ -n "$(ss -ltnH "( sport = :$1 )")" ]]; }

configure() {
  local port=8080
  if [[ ! -f .env ]]; then
    NEW_INSTALL=true
    # The database only accepts the password it was created with.
    if docker volume ls -q --filter "label=com.docker.compose.project=$(basename "${PWD}" | tr '[:upper:]' '[:lower:]')" | grep -q pgdata; then
      fatal "There is a database from an earlier install, but its settings (${PWD}/.env) are missing. Restore that file first."
    fi
    if [[ -z "${DOMAIN}" ]] && { : </dev/tty; } 2>/dev/null; then
      read -r -p "Domain for the dashboard (e.g. monitor.example.com): " DOMAIN </dev/tty
    fi
    (umask 077 && touch .env)
  fi

  if [[ -n "${DOMAIN}" ]]; then
    [[ "${DOMAIN}" =~ ^[A-Za-z0-9.-]+$ ]] || fatal "The domain must look like monitor.example.com, without https://"
    put CORS_ORIGIN "https://${DOMAIN}"
    put PUBLIC_BASE_URL "https://${DOMAIN}"
  fi
  DOMAIN="$(setting PUBLIC_BASE_URL)"
  DOMAIN="${DOMAIN#https://}"
  [[ -n "${DOMAIN}" ]] || { if [[ "${NEW_INSTALL}" == true ]]; then rm -f .env; fi; fatal "A domain is needed: add --domain monitor.example.com"; }

  put_if_missing ADMIN_PASSWORD "${ADMIN_PASSWORD:-$(random 10)}"
  put_if_missing JWT_SECRET "$(random 64)"
  put_if_missing AGENT_API_KEY "$(random 32)"
  if [[ "${NEW_INSTALL}" == true ]]; then
    put REDIS_PASSWORD "$(random 32)"
    put DB_PASSWORD "$(random 32)"
  fi

  # Decided once, because later the ports are in use by our own web container.
  if [[ -z "$(setting WEB_HTTP)" ]]; then
    if port_in_use 80 || port_in_use 443; then
      while port_in_use "${port}"; do port=$((port + 1)); done
      put WEB_HTTP "127.0.0.1:${port}"
      put WEB_HTTPS "127.0.0.1:0"
      put TRUSTED_PROXIES private_ranges
    else
      put WEB_HTTP 80
      put WEB_HTTPS 443
    fi
  fi
  if behind_other_server; then put SITE_ADDRESS ":80"; else put SITE_ADDRESS "${DOMAIN}"; fi
  put COMPOSE_PROFILES web
  # Lets plain "docker compose" commands work in this folder.
  put COMPOSE_FILE docker-compose.prod.yml
}

behind_other_server() { [[ "$(setting WEB_HTTP)" == 127.0.0.1:* ]]; }

start() {
  echo "Building and starting, this takes a few minutes the first time ..."
  # One image at a time, for servers with little memory.
  if ! { COMPOSE_PARALLEL_LIMIT=1 docker compose build && docker compose up -d --wait; } >deploy.log 2>&1; then
    tail -n 30 deploy.log
    fatal "It did not start. Full output: ${PWD}/deploy.log. Backend messages: cd ${PWD} && docker compose logs backend"
  fi
  ok "Running"
}

write_nginx_config() {
  cat >nginx-site.conf <<EOF
server {
    listen 80;
    server_name ${DOMAIN};

    location / {
        proxy_pass http://$(setting WEB_HTTP);
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host \$host;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
    }
}
EOF
}

https_works() {
  local _
  for _ in $(seq "$1"); do
    curl -fsS --max-time 5 "https://${DOMAIN}/health" >/dev/null 2>&1 && return
    sleep 3
  done
  return 1
}

finish() {
  if [[ -f "${FRONTEND_DIR}/index.html" ]]; then
    # Installed before the web container existed: nginx serves the dashboard from this folder.
    docker compose cp web:/srv/. "${FRONTEND_DIR}/" >/dev/null 2>&1
    ok "Updated the dashboard files in ${FRONTEND_DIR}"
  fi

  if https_works "$(behind_other_server && echo 1 || echo 20)"; then
    ok "https://${DOMAIN} works"
  elif behind_other_server; then
    write_nginx_config
    warn "Another web server uses ports 80 and 443, so it has to pass ${DOMAIN} on. For nginx:"
    cat <<EOF

    sudo cp ${PWD}/nginx-site.conf /etc/nginx/conf.d/server-monitor.conf
    sudo nginx -t && sudo systemctl reload nginx
    sudo certbot --nginx -d ${DOMAIN}

  For another web server: send ${DOMAIN} to http://$(setting WEB_HTTP), with WebSocket support.
EOF
  else
    warn "https://${DOMAIN} does not answer yet. Check that:"
    echo "  - ${DOMAIN} points to this server's address"
    echo "  - ports 80 and 443 are open in your provider's firewall"
    echo "  The certificate is requested again automatically. Messages: cd ${PWD} && docker compose logs web"
  fi

  echo
  echo "  Dashboard: https://${DOMAIN}"
  if [[ "${NEW_INSTALL}" == true ]]; then
    echo "  Username:  admin"
    echo "  Password:  $(setting ADMIN_PASSWORD)"
    echo "  Next: log in, open API Keys, create a key, and paste the command it shows on each server."
  fi
}

main() {
  parse_args "$@"
  [[ "$(uname -s)" == Linux ]] || fatal "This installs on a Linux server. For development, see README.md"
  [[ "$(id -u)" -eq 0 ]] || fatal "Run this with sudo"
  install_tools
  get_code
  configure
  start
  finish
}

# Last line, so that a download that stops halfway runs nothing, and an update of this file is safe.
main "$@"
