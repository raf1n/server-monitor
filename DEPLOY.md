# Deployment Guide

## Install

You need a Linux server with 2 GB of memory (swap counts), and a domain that points to it. Ports 80 and 443 must be open in your provider's firewall.

```bash
curl -fsSL https://raw.githubusercontent.com/raf1n/server-monitor/main/deploy.sh |
  sudo bash -s -- --domain monitor.example.com
```

This installs Docker if needed, downloads the project to `/opt/server-monitor`, creates the passwords, starts everything and prints your login. The HTTPS certificate is requested and renewed automatically.

| Option | Description |
| --- | --- |
| `--domain` | Address of the dashboard. Pass it again with another name to change it |
| `--admin-password` | First password of `admin` (default: a random one, shown at the end) |
| `--dir` | Where to install (default: `/opt/server-monitor`) |

### On a server that already runs nginx

Start nginx before running the script. Ports 80 and 443 are then in use, so the dashboard only listens on `127.0.0.1:8080` (or the next free port, which the script prints). The script does not touch nginx. Add this site yourself, with a certificate, because login and agents need HTTPS:

```nginx
server {
    listen 80;
    server_name monitor.example.com;

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

## Update

Run the install command again, with or without `--domain`. Settings, passwords and data are kept.

**From a version where nginx served the dashboard files:** this works too, and your nginx config can stay as it is. The script updates the files in `/var/www/server-monitor-frontend`.

## Settings

They are in `/opt/server-monitor/.env`. [.env.example](.env.example) lists them all, including the mail server for email alerts. Apply a change with:

```bash
cd /opt/server-monitor && sudo docker compose up -d
```

`ADMIN_PASSWORD` only counts the first time. Change it later on the Profile page.

## Logs and backups

```bash
cd /opt/server-monitor
sudo docker compose logs -f backend      # or: web, postgres, redis
sudo docker compose exec -T postgres pg_dump -U postgres server_monitor | gzip > backup.sql.gz
```

Docker keeps at most 30 MB of logs for each container.

Keep a copy of `.env` with the backup: it holds the database password.

## How it fits together

```
Browser and agents
  │ HTTPS
  ▼
web (Caddy)      dashboard files and certificate
  ▼
backend          127.0.0.1:3300, not reachable from outside
  ├── postgres   TimescaleDB, internal
  └── redis      internal
```

## Adding Agents to Monitor

Each agent needs its own API key. There are two ways to authenticate agents:

### Per-server keys (recommended)

1. Log in to the dashboard as admin
2. Go to **API Keys** in the sidebar and click **Create Key**. Enter an ID for the server: the key only works for that one.
3. Paste the command it shows you on the server to monitor

The command works with and without root. See [Installing agents on servers](README.md#installing-agents-on-servers) for what each way can see, and `--help` for all options.

### Master key (optional, for your own servers)

You can set `AGENT_API_KEY` in your `.env` as a shared master key. This key works for all servers without creating individual keys in the dashboard — useful for your own infrastructure where you don't need per-server revocation.

```bash
# In .env
AGENT_API_KEY=$(openssl rand -hex 32)
```

Agents using the master key and agents using per-server keys can coexist. The ingest endpoint checks the master key first, then falls back to per-server keys in the database.

## Security Checklist

- [ ] Strong `ADMIN_PASSWORD`
- [ ] Per-server API keys created from the dashboard (not the shared master key)
- [ ] Revoke keys immediately when a server is decommissioned
- [ ] Database backups configured (`pg_dump` or volume snapshots)
- [ ] VPS firewall: only ports 80, 443 and 22 (SSH) open
- [ ] `ALLOW_REGISTRATION=false` (default) — no open sign-ups
- [ ] Regular updates (run the install command again)
