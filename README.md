# Server Monitor

Real-time server monitoring and observability platform — lightweight, self-hosted, inspired by Datadog.

Collects CPU, memory, disk, network, ports, processes, and Docker container metrics from multiple servers via a lightweight agent, streams them through a NestJS backend with Redis queueing and TimescaleDB storage, and visualizes everything in a real-time React dashboard.

## Architecture

```
┌──────────┐   POST /ingest    ┌──────────┐   subscribe   ┌──────────┐
│  Agent   │ ──────────────────→│ Backend  │ ←──────────── │ Frontend │
│ (per VPS)│   (per-server key) │ (NestJS) │  (Socket.IO)  │ (React)  │
└──────────┘                    ├──────────┤               └──────────┘
                                │  Redis   │
                                │ (BullMQ) │
                                ├──────────┤
                                │ Worker   │
                                ├──────────┤
                                │Timescale │
                                │   DB     │
                                └──────────┘
```

**Data flow**: Agent → HTTP POST → Redis Queue → Worker → DB + Redis Pub/Sub → WebSocket → Dashboard

## Quick Start

### Option A: Docker (recommended)

```bash
# 1. Clone and install dependencies
git clone <repo-url> && cd server-monitor
pnpm install

# 2. Start everything (PostgreSQL, Redis, backend, frontend)
docker compose up --build

# 3. (Optional) Start a demo agent
pnpm dev:agent
```

Open **http://localhost:5173** — runs in demo mode automatically if no backend is detected.

### Option B: Local development

```bash
# 1. Clone and install dependencies
git clone <repo-url> && cd server-monitor
pnpm install

# 2. Start infrastructure (PostgreSQL + Redis)
docker compose up -d postgres redis

# 3. Start backend + frontend
pnpm dev

# 4. (Optional) Start a demo agent
pnpm dev:agent
```

Open **http://localhost:5173** — runs in demo mode automatically if no backend is detected.

## Deployment

### Dashboard server

You need a Linux server and a domain that points to it. Then:

```bash
curl -fsSL https://raw.githubusercontent.com/raf1n/server-monitor/main/deploy.sh |
  sudo bash -s -- --domain monitor.example.com
```

It installs Docker if needed, creates all passwords, sets up HTTPS, and prints your login. Run the same command again to update. If the server already runs nginx, it leaves that alone and tells you which local address to point nginx at. See [DEPLOY.md](DEPLOY.md) for an example.

### Installing agents on servers

After logging in, go to **API Keys**, create a key, and paste the command it shows you on the server you want to monitor:

```bash
curl -fsSL https://your-domain/install.sh | bash -s -- --api-key <key> --server-id <id>
```

**No root needed.** Run it as the user who runs your PM2 apps. It installs into `~/.server-monitor-agent`, runs as that user, and starts again after a reboot. Node.js is downloaded for the agent if the server has none. The installer sends a first report and tells you what the agent can see.

| Installed as | PM2 apps it sees | Docker |
|---|---|---|
| A normal user | That user's | If the user is in the `docker` group |
| `sudo bash` | The user running PM2 | Yes |
| `sudo bash -s -- --user root` | Every user's | Yes |

Without root, the names of other users' processes behind open ports can be missing. Membership of the `docker` group is nearly as powerful as root, so add a user to it only if you accept that.

Run the same command again to update (no key needed), or with `--uninstall` to remove the agent.

```bash
journalctl --user -u server-monitor-agent -f     # logs, installed as a normal user
sudo journalctl -u server-monitor-agent -f       # logs, installed with sudo
```

### Alerts

| What | When |
|---|---|
| CPU, memory, disk | Over the limits on the Settings page |
| Server down | No reports for a minute, or 3 missed reports if that is longer |
| Container crashed | It stopped by itself with an error |
| PM2 app | It crashed, or restarted 3 or more times within 5 minutes |
| Website down | Two failed checks in a row. Add addresses on the **Websites** page |
| SSL certificate | 14 and 3 days before it expires |

### Ports

| Service    | Port                                  |
| ---------- | ------------------------------------- |
| Frontend   | `5173` (dev) / `443` (prod) |
| Backend    | `3300`                                |
| PostgreSQL | `5434` (dev) / internal only (prod)   |
| Redis      | `6379` (dev) / internal only (prod)   |

## Project Structure

```
server-monitor/
├── apps/
│   ├── agent/          # Server-side metrics collector
│   │   └── src/
│   │       ├── index.ts           # Entry point, CLI args
│   │       ├── collector.ts       # Builds one report from all sources
│   │       ├── sender.ts          # HTTP POST to backend (retry + buffer)
│   │       ├── system-collector.ts# OS process collection
│   │       ├── pm2-collector.ts   # PM2 apps, read from the PM2 daemon
│   │       └── docker-collector.ts# Containers, read from the Docker socket
│   │
│   ├── backend/        # NestJS API server
│   │   └── src/
│   │       ├── main.ts
│   │       ├── app.module.ts
│   │       ├── auth/             # JWT auth, roles guard, login
│   │       ├── api-keys/         # Per-server API key management
│   │       ├── users/            # User management + registration
│   │       ├── ingest/           # POST /ingest endpoint
│   │       ├── workers/          # BullMQ metrics processor
│   │       ├── websocket/        # Socket.IO real-time gateway
│   │       ├── servers/          # Server registry API
│   │       ├── alerts/           # Alerts CRUD + threshold evaluation
│   │       ├── notifications/    # Email/webhook/Telegram/Discord dispatch
│   │       ├── settings/         # Key-value settings store
│   │       ├── database/         # TypeORM entities + TimescaleDB setup
│   │       ├── redis/            # Redis pub/sub clients
│   │       └── agent-distribution/ # Agent binary serving
│   │
│   └── frontend/       # React + Vite dashboard
│       └── src/
│           ├── App.tsx
│           ├── components/dashboard/  # UI components
│           │   ├── pages/             # Page-level views
│           │   └── *.tsx              # Dashboard widgets
│           ├── layouts/               # Layout components (e.g. DashboardLayout)
│           ├── pages/                 # Top-level page components
│           ├── router.tsx             # Route definitions
│           ├── store/                 # Redux store (RTK + feature slices)
│           ├── hooks/                 # React hooks
│           └── lib/                   # Types, utils, mock data
│
└── packages/
    └── shared/         # Shared TypeScript types
```

## Scripts

| Command                    | Description                                                 |
| -------------------------- | ----------------------------------------------------------- |
| `pnpm dev`                 | Start all packages in parallel                              |
| `pnpm dev:frontend`        | Frontend only (Vite dev server)                             |
| `pnpm dev:backend`         | Backend only (NestJS watch mode)                            |
| `pnpm dev:agent`           | Agent only (collects from local machine)                    |
| `pnpm build`               | Build all packages                                          |
| `pnpm typecheck`           | TypeScript check all packages                               |
| `pnpm lint`                | Lint all packages                                           |
| `pnpm lint:fix`            | Auto-fix lint and formatting issues                         |
| `pnpm docker:up`           | Start dev containers (PostgreSQL, Redis, backend, frontend) |
| `pnpm docker:down`         | Stop dev containers (`-- -v` to wipe volumes)               |
| `pnpm docker:rebuild`      | Rebuild and restart dev containers                          |
| `pnpm docker:logs`         | Tail dev container logs                                     |
| `pnpm docker:prod:up`      | Start prod containers                                       |
| `pnpm docker:prod:stop`    | Stop prod containers without removing them                  |
| `pnpm docker:prod:down`    | Stop and remove prod containers (`-- -v` to wipe volumes)   |
| `pnpm docker:prod:rebuild` | Rebuild and restart prod containers                         |
| `pnpm docker:prod:logs`    | Tail prod container logs                                    |
| `pnpm deploy`              | Install or update a server (deploy.sh)                      |

## Configuration

### Agent (`apps/agent/.env`)

| Variable        | Default                 | Description                                            |
| --------------- | ----------------------- | ------------------------------------------------------ |
| `SERVER_ID`     | `srv-prod-01`           | Unique server identifier                               |
| `API_URL`       | `http://localhost:3300` | Backend ingest endpoint                                |
| `API_KEY`       | —                       | API key (per-server key from dashboard, or master key) |
| `INTERVAL_MS`   | `60000`                 | Collection interval in ms (default 60s)                |
| `MAX_RETRIES`   | `3`                     | Send retry attempts before buffering                   |
| `RETRY_BACKOFF` | `1000`                  | Base retry backoff in ms (exponential, +random jitter) |

### Root `.env` (production)

| Variable                 | Required | Description                                                   |
| ------------------------ | -------- | ------------------------------------------------------------- |
| `JWT_SECRET`             | Yes      | Secret for signing JWT tokens (min 32 chars in production)    |
| `ADMIN_PASSWORD`         | Yes      | Admin user password (username defaults to `admin`)            |
| `AGENT_API_KEY`          | Yes      | Master API key — works for all agents                         |
| `REDIS_PASSWORD`         | Yes      | Password for Redis authentication                             |
| `DB_PASSWORD`            | Yes      | Password for PostgreSQL                                       |
| `CORS_ORIGIN`            | No       | Frontend origin for CORS (e.g. `https://monitor.example.com`) |
| `PUBLIC_BASE_URL`        | No       | Backend base URL used by `install.sh`                         |
| `ALLOW_REGISTRATION`     | No       | `true` to allow open user registration (default: `false`)     |
| `METRICS_RETENTION_DAYS` | No       | Auto-drop snapshots older than N days (default: `7`)          |

### Frontend (`apps/frontend/.env`)

| Variable          | Default | Description                                                   |
| ----------------- | ------- | ------------------------------------------------------------- |
| `VITE_API_URL`    | —       | Backend URL for REST (empty = same-origin `/api/`)            |
| `VITE_SOCKET_URL` | —       | Backend URL for WebSocket (empty = same-origin `/socket.io/`) |

### Notification Channels

Set channel addresses on the Settings page, where **Send test** checks each one, or in `.env`.
Email also needs a mail server, which is set only in `.env`:

| Variable                       | Channel                                    |
| ------------------------------ | ------------------------------------------ |
| `NOTIFICATION_DISCORD_WEBHOOK` | Discord webhook URL                        |
| `WEBHOOK_URL`                  | HTTP POST URL for generic webhook dispatch |
| `TELEGRAM_BOT_TOKEN`           | Telegram bot token                         |
| `TELEGRAM_CHAT_ID`             | Telegram chat/group ID                     |
| `SMTP_HOST`                    | Mail server for email alerts               |
| `SMTP_PORT`                    | Mail server port (default: `587`)          |
| `SMTP_USER`                    | Mail server username, if it needs one      |
| `SMTP_PASSWORD`                | Mail server password, if it needs one      |
| `SMTP_FROM`                    | Sender address (default: `SMTP_USER`)      |
| `NOTIFICATION_EMAIL`           | Address that receives email alerts         |

### When alerts are sent

- **Server down:** after 3 missed reports, and never sooner than 60 seconds. A second alert says when it is back.
- **CPU and memory:** after 3 minutes over the threshold. Change this with the `alert.sustain.minutes` setting (`PUT /api/settings`).
- **Disk:** as soon as it is over the threshold.
- Each incident sends one alert, one more if a warning becomes critical, and one when it has been back to normal for 3 minutes.

## Authentication

### Users

- First admin user is auto-created from `ADMIN_PASSWORD` on first boot
- Open registration is disabled by default (`ALLOW_REGISTRATION=false`)
- Admins can create viewer accounts via `POST /api/users/create`
- A login lasts 24 hours. Logging out ends it at once, and changing the password also logs out all other devices

### Logs

Admins can read the last lines of PM2 apps and Docker containers from the **PM2 Apps** and **Containers** pages. This is off until you allow it on a server, with **Allow reading logs** when you create its key, or later with:

```bash
curl -fsSL https://your-domain/install.sh | bash -s -- --allow-logs
```

The server needs an API key with its own server ID. The agent hides common kinds of passwords and keys, the backend never saves logs, and it notes who opened which log. See the [agent's README](apps/agent/README.md#logs).

### Agent API Keys

Two authentication methods for agents:

1. **Per-server keys** (recommended) — created from the dashboard's API Keys page, each works for one server ID only and can be revoked on its own. Keys made before the server ID was required still work for all servers: replace them
2. **Master key** — set `AGENT_API_KEY` in `.env`, works for all servers, useful for your own infrastructure

Both can coexist. The ingest endpoint checks the master key first, then per-server keys in the database. Each key can send up to 100 MB per server per hour; change that with `INGEST_MAX_MB_PER_HOUR`.

## Alert Thresholds

Alerts are evaluated server-side on every metric ingest, with configurable thresholds:

| Setting key (DB)          | Default | Description                   |
| ------------------------- | ------- | ----------------------------- |
| `threshold.cpu.critical`  | `85`    | CPU % triggers critical alert |
| `threshold.cpu.warn`      | `70`    | CPU % triggers warning alert  |
| `threshold.mem.critical`  | `90`    | Memory % triggers critical    |
| `threshold.mem.warn`      | `80`    | Memory % triggers warning     |
| `threshold.disk.critical` | `90`    | Disk % triggers critical      |

Save via the Settings page in the dashboard, or directly via `PUT /settings`.

Thresholds are served to the dashboard via `GET /alerts/thresholds` for real-time visual coloring.

## API Endpoints

### Public (no auth)

| Method | Path              | Description                              |
| ------ | ----------------- | ---------------------------------------- |
| `POST` | `/ingest`         | Receive agent metrics (API key auth)     |
| `GET`  | `/health`         | Health check (DB + Redis)                |
| `GET`  | `/health/version` | Build information (version + build hash) |
| `POST` | `/auth/login`     | Login, returns JWT                       |
| `GET`  | `/agent.js`       | Download bundled agent                   |
| `GET`  | `/install.sh`     | Download agent install script            |

### Authenticated (JWT required)

| Method  | Path                          | Description                                        |
| ------- | ----------------------------- | -------------------------------------------------- |
| `GET`   | `/servers`                    | List all registered servers                        |
| `PATCH` | `/servers/:id`                | Set `label` or `disabled` (admin)                  |
| `DELETE`| `/servers/:id`                | Delete a server with its data, revoke its keys (admin) |
| `GET`   | `/servers/:id/metrics`        | Historical metric points (interval-aware sampling) |
| `GET`   | `/servers/:id/metrics/latest` | Latest raw snapshot (full ServerStats)             |
| `GET`   | `/servers/:id/processes`      | Latest process snapshot                            |
| `POST`  | `/servers/:id/logs`           | Last lines of an app's log (admin)                 |
| `GET`   | `/servers/:id/containers`     | Latest container stats snapshot                    |
| `GET`   | `/alerts`                     | List alerts (filterable)                           |
| `PATCH` | `/alerts/:id/acknowledge`     | Acknowledge an alert                               |
| `PATCH` | `/alerts/acknowledge-all`     | Acknowledge all alerts                             |
| `GET`   | `/alerts/thresholds`          | Get computed alert thresholds                      |
| `GET`   | `/settings`                   | Get all settings                                   |
| `PUT`   | `/settings`                   | Save a setting                                     |
| `GET`   | `/notifications`              | Notification history                               |
| `GET`   | `/users/me`                   | Current user profile                               |
| `PATCH` | `/users/me`                   | Update profile                                     |

### Admin only

| Method   | Path                   | Description             |
| -------- | ---------------------- | ----------------------- |
| `POST`   | `/users/create`        | Create a viewer account |
| `GET`    | `/api-keys`            | List API keys           |
| `POST`   | `/api-keys`            | Create a new API key    |
| `POST`   | `/api-keys/:id/revoke` | Revoke an API key       |
| `DELETE` | `/api-keys/:id`        | Delete an API key       |

## Tech Stack

| Layer      | Technology                                                                |
| ---------- | ------------------------------------------------------------------------- |
| Frontend   | React 18, Redux Toolkit (RTK), Vite 5, TypeScript, Tailwind CSS, Recharts |
| UI Library | shadcn/ui (Radix primitives)                                              |
| Backend    | NestJS 10, TypeScript, Socket.IO                                          |
| Database   | PostgreSQL 16 + TimescaleDB                                               |
| Queue      | BullMQ (Redis)                                                            |
| Agent      | Node.js, systeminformation (Docker stats), PM2                            |

## License

MIT
