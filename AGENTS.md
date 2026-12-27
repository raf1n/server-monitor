# server-monitor

Real-time server monitoring platform. Lightweight, self-hosted, inspired by Datadog.

## Architecture

```
Agent (VPS) → HTTP POST /ingest → Backend → TimescaleDB, alerts and WebSocket → React Dashboard
```

## Monorepo

pnpm workspaces at `apps/*`, `packages/*`.

| Package | Path | Tech | Module |
|---|---|---|---|
| `@server-monitor/agent` | `apps/agent` | Node.js + systeminformation | CJS |
| `@server-monitor/backend` | `apps/backend` | NestJS 11 | CJS |
| `@server-monitor/frontend` | `apps/frontend` | React 18 + Vite 6 | ESM (type:module) |
| `@server-moditor/shared` | `packages/shared` | TypeScript types | CJS + ESM |

## Commands

```bash
pnpm install

# Dev (start postgres + redis first)
docker compose up -d postgres redis
pnpm dev                        # backend (NestJS watch) + frontend (Vite) in parallel
pnpm dev:agent                  # demo agent (separate terminal)

# Verify
pnpm lint
pnpm typecheck
pnpm test

# Build
pnpm build

# Production Docker
pnpm docker:prod:up
pnpm docker:prod:rebuild
```

## Critical facts

- **Guide**: `HOW-IT-WORKS.md` explains the system to people. Update it when a change makes it wrong.
- **Tests**: `pnpm test` runs Jest in the backend and Vitest in the frontend. Specs sit next to the code as `*.spec.ts`. The agent uses Vitest.
- **Report path**: `scripts/report-test.mjs` (run by `scripts/smoke-test.sh`) sends reports to a real backend and checks what is saved, shown live and alerted. It only looks from the outside, so it must keep passing unchanged when the inside changes.
- **No queue**: `ingest/reports.service.ts` saves a report before the agent gets its answer. When saving fails the agent must get an error, because then it keeps the report and sends it again. Only a report that can never be saved gets a 400, which makes the agent drop it. Reports of one server are handled one at a time, since alerts compare each with the one before.
- **CI**: `.github/workflows/ci.yml` builds, typechecks, lints and tests every pull request, then boots the backend against TimescaleDB and Redis.
- **Quote styles differ intentionally.** Backend Prettier uses `singleQuote: true`; frontend uses `singleQuote: false` (double quotes). Per-app Prettier config, no root config.
- **`build-info.json` is auto-generated** by `scripts/generate-build-info.mjs` (runs as `predev`/`prebuild` in backend + frontend). Reads `git describe`. Gitignored.
- **Redis must be running** even in dev — rate limiting (`@nestjs/throttler`) uses Redis storage.
- **Origin check**: `common/request-origin.ts` refuses changes and WebSocket connections from other sites, and only JSON bodies are read. The login cookie reaches every port of the host name, so it is not proof on its own.
- **Sessions**: a login token only counts while its session is in Redis under `sessions:<userId>` (`auth/sessions.service.ts`). Logout and password changes remove it there and close its WebSocket, so check every token with `SessionsService.find()`, never with the signature alone.
- **Page security headers** are in `apps/frontend/Caddyfile`. A new outside font, script or API must be allowed in its `Content-Security-Policy`.
- **Logs**: the answer to `/ingest` lists the logs an admin has open, and the agent sends them to `/ingest/logs`. This is the only thing an agent accepts from the dashboard: keep it to reading apps that it reports itself. Logs need `--allow-logs` and a key for that one server, and stay in memory (`logs.service.ts`): never put them in Redis or the database.
- **API keys** need a server ID. `ingest-quota.service.ts` limits the MB per hour for each key and server.
- **Ingest endpoint is outside `/api` prefix**: `POST /ingest` (not `/api/ingest`). Same for `/health`, `/agent.js`, `/install.sh`.
- **ValidationPipe strips unknown properties** (`whitelist: true`). Extra fields in request bodies are silently removed.
- **`DB_SYNCHRONIZE=true`** in dev/first deploy only. Must be `false` in production.
- **Agent dev**: uses `tsx watch`. **Agent bundle** for distribution: `cd apps/agent && pnpm bundle` (produces single-file CJS `dist/agent.js` with shebang via esbuild).
- **Backend address in the dashboard**: always take it from `apps/frontend/src/lib/backend.ts`.
- **Required env vars** (app fails without): `JWT_SECRET`, `AGENT_API_KEY`, `ADMIN_PASSWORD`, `REDIS_PASSWORD`, `DB_PASSWORD`.
- **`deploy.sh`** installs and updates the dashboard server. The `web` container (Caddy) serves the frontend with HTTPS, or listens on localhost behind an existing web server. It must never change an existing password in `.env`. `scripts/deploy-test.sh` tests it in CI only. New public backend routes outside `/api` must be added to `apps/frontend/Caddyfile`.
- **Agent sources**: PM2 is read from the daemon's own socket (`~/.pm2/rpc.sock`), Docker from `/var/run/docker.sock`. Neither needs a command line tool. `pm2Status` and `dockerStatus` say why data is missing, so never report a failed read as an empty list with status `ok`. Container crash alerts fire on `running`→`exited`, except for exit codes 0 and 143.
- **PM2 alerts**: `ingest/pm2-watch.ts` decides, `reports.service.ts` raises. Its state is in Redis under `pm2:apps:<serverId>`.
- **Website checks**: `site-checks/` in the backend, every 60 seconds. Two failures in a row raise an alert.
- **Compression**: `database-init.service.ts` sets it up at startup. It needs chunks shorter than the retention time. `scripts/smoke-test.sh` proves it in CI.
- **Agent installer**: `apps/agent/install.sh` works with and without root. `scripts/agent-install-test.sh` tests every way in CI only, because it changes the system.
- **`readReport()`** in `apps/backend/src/ingest/report.ts` is the only place that checks the fields of a report. Add a new field of `ServerStats` there, and a column to `metric-snapshot.entity.ts` with a migration when it must be saved. Fields without a column are only sent live.
