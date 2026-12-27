# How it works

A short guide to the whole system, for anyone who wants to understand or change the code. It takes about 10 minutes to read. To install Server Monitor, see [DEPLOY.md](DEPLOY.md).

## The big picture

There are three programs:

| Program | Runs on | Job |
|---|---|---|
| [Agent](apps/agent) | Every server you watch | Measures the server and sends a report every 10 seconds |
| [Backend](apps/backend) | The dashboard server | Checks and saves reports, raises alerts, answers the dashboard |
| [Dashboard](apps/frontend) | Your browser | Shows it all |

The backend uses two stores:

- **PostgreSQL**, with the TimescaleDB extension, keeps everything that must last.
- **Redis** keeps small, short-lived facts, such as who is logged in.

In production a web server called Caddy stands in front. It handles HTTPS, serves the dashboard's files, and passes everything else to the backend.

Agents always call the backend, never the other way around. A watched server therefore needs no open port.

## Follow one report

Everything else builds on this path, so learn it first.

**On the watched server**

1. Every 10 seconds, `tick()` in [index.ts](apps/agent/src/index.ts) starts a new report.
2. [collector.ts](apps/agent/src/collector.ts) reads CPU, memory, disks, network, ports, processes, PM2 and Docker, all at the same time. A slow read cannot hold up the report: [steady.ts](apps/agent/src/steady.ts) uses the last known value instead.
3. [sender.ts](apps/agent/src/sender.ts) sends the report to `POST /ingest` with the server's API key.

**On the dashboard server**

4. [ingest.controller.ts](apps/backend/src/ingest/ingest.controller.ts) receives it. First, `readReport()` in [report.ts](apps/backend/src/ingest/report.ts) checks every field: wrong numbers are refused and unknown fields are dropped.
5. Then the controller checks the API key, and that the server has not sent too much this hour.
6. [reports.service.ts](apps/backend/src/ingest/reports.service.ts) does the work, in this order:
   1. mark the server as online
   2. save the report in the database
   3. raise alerts if something is wrong
   4. send the report to open dashboards
7. The agent gets its answer.

### What if saving fails?

The agent only gets a "yes" after the report is saved. What it does next depends on the answer:

| Answer | Meaning | What the agent does |
|---|---|---|
| 202 | Saved | Goes on |
| 400 or 413 | This report can never be saved | Throws it away |
| Anything else, or no answer | A problem that may pass | Tries 3 times, then keeps the report and sends it later |

The agent keeps up to 60 reports, which is about 10 minutes. They are in a file, so they survive a restart. If a report arrives twice, it is saved once.

Reports of one server are handled one at a time, because alerts compare each report with the one before. Different servers do not wait for each other.

## How the dashboard gets its data

It uses two ways at once:

| Way | Used for | Code |
|---|---|---|
| Normal requests to `/api/...` | History, lists, settings, and every change you make | The `...Api.ts` files in [features](apps/frontend/src/features) |
| A live connection (WebSocket) | New reports and alerts of the selected server | [socketService.ts](apps/frontend/src/features/socket/socketService.ts), and [stats.gateway.ts](apps/backend/src/websocket/stats.gateway.ts) in the backend |

When you open a server, the page first loads its history and last report. After that, each live report updates the numbers and adds a point to the charts.

Both ways put their data in one shared store ([store](apps/frontend/src/store/index.ts)), and the pages read from it. The list of pages is in [router.tsx](apps/frontend/src/router.tsx).

## Alerts

| Alert | When it is raised | Code |
|---|---|---|
| High CPU or memory | Over the limit for 3 minutes | [metric-incident.ts](apps/backend/src/alerts/metric-incident.ts) |
| Disk almost full | At once | the same file |
| Server is down | No report for 1 minute, or for 3 reports if that is longer | [availability.service.ts](apps/backend/src/availability/availability.service.ts) |
| PM2 app crashed or keeps restarting | It crashed, or it restarted 3 times in 5 minutes | [pm2-watch.ts](apps/backend/src/ingest/pm2-watch.ts) |
| Container crashed | It was running and stopped with an error | [reports.service.ts](apps/backend/src/ingest/reports.service.ts) |
| Website is down | 2 failed checks in a row, one check per minute | [site-checks.service.ts](apps/backend/src/site-checks/site-checks.service.ts) |
| Certificate expires | 14 days and 3 days before | the same file |

You get one message when a problem starts, not one per report, and one more if a warning becomes critical. Except for container crashes and certificates, you also get one when it is over. You can change the limits on the Settings page.

Every alert goes through `raise()` in [alerts.service.ts](apps/backend/src/alerts/alerts.service.ts). It saves the alert, shows it on open dashboards, and sends it by email, webhook, Discord or Telegram ([notification-delivery.service.ts](apps/backend/src/notifications/notification-delivery.service.ts)).

If the backend itself was down, it does not blame the servers: it starts counting silence again from the moment it is back.

## Reading app logs

The backend cannot call an agent, so logs take a detour:

1. An admin opens the log of an app in the dashboard.
2. The backend remembers that this log is wanted.
3. The agent sends its next report, and the answer says which logs are wanted.
4. The agent reads the last 200 lines, hides what looks like a password, and sends them every 3 seconds.
5. When the admin closes the log, the agent stops within about half a minute.

Logs can hold private data, so three rules apply. They are off unless the agent was installed with `--allow-logs`. They need an API key made for that one server. They stay in the backend's memory and are never saved. The code is in [logs.service.ts](apps/backend/src/logs/logs.service.ts) and [log-relay.ts](apps/agent/src/log-relay.ts).

## What is stored where

**PostgreSQL**. Each table is described by one file in [entities](apps/backend/src/database/entities).

| Table | Holds |
|---|---|
| `metric_snapshots` | Every report. Compressed after a day or two, deleted after about 7 days (`METRICS_RETENTION_DAYS`) |
| `servers` | One row per watched server: name, label, online or offline, last report |
| `alerts`, `notifications` | What was raised, and which messages were sent or failed |
| `settings` | Limits and message channels, for all servers or for one |
| `users`, `api_keys` | Accounts and keys. Only a hash is kept, never the password or key itself |
| `site_checks` | The websites to check, and their last result |

**Redis**

| Holds | If it is lost |
|---|---|
| Open logins | Everyone has to log in again |
| Which problems are going on | A problem that is still there may be announced again |
| Counters for request and upload limits | They start again from zero |

## How it is protected

- **Agents** each have an API key that works for one server. A stolen key cannot send reports in the name of another server. The master key `AGENT_API_KEY` works for all servers, so avoid it.
- **Dashboard users** get a cookie that page scripts cannot read. A login lasts 24 hours and only counts while Redis knows it, so logging out really ends it ([sessions.service.ts](apps/backend/src/auth/sessions.service.ts)).
- **Every backend address needs a login**, unless it is marked `@Public()`, such as the login itself and `/ingest`, which asks for an API key instead. Changes to servers, keys and settings also need the admin role.
- **Other websites** cannot use your login: requests from them are refused ([request-origin.ts](apps/backend/src/common/request-origin.ts)).
- **An agent takes only one thing from the backend**: which logs to send. It cannot be told to run a command.

## Where to change what

| I want to... | Look in |
|---|---|
| measure something new | [collector.ts](apps/agent/src/collector.ts), [types.ts](packages/shared/src/types.ts), then [report.ts](apps/backend/src/ingest/report.ts) |
| save it too | also add a column in [metric-snapshot.entity.ts](apps/backend/src/database/entities/metric-snapshot.entity.ts) and a file in [migrations](apps/backend/src/database/migrations) |
| add or change an alert | [alerts](apps/backend/src/alerts), or [ingest](apps/backend/src/ingest) for PM2 and containers |
| send alerts somewhere new | [notifications](apps/backend/src/notifications) |
| change a page | [pages](apps/frontend/src/components/dashboard/pages), or [dashboard-home.tsx](apps/frontend/src/pages/dashboard-home.tsx) for the home page |
| change how the agent is installed | [install.sh](apps/agent/install.sh) |
| change how the dashboard server is installed | [deploy.sh](deploy.sh), [docker-compose.prod.yml](docker-compose.prod.yml), [Caddyfile](apps/frontend/Caddyfile) |

Each folder in the backend is one topic. A `controller` receives requests, a `service` does the work, and a `module` connects the two. Tests are next to the code, in files that end in `.spec.ts`.

## See it for yourself

Set up local development as in the [README](README.md#option-b-local-development). Instead of `pnpm dev`, use three terminals, so that you can stop each part on its own: `pnpm dev:backend`, `pnpm dev:frontend` and `pnpm dev:agent`. Then try:

1. **See a report.** In the browser's developer tools, open Network, then WS. A `stats` message arrives every 10 seconds.
2. **Take a server down.** Stop the agent. After about a minute you get the alert "is down". Start it again and you get "is back".
3. **Lose nothing.** Stop the backend for a minute while the agent runs, then start it again. The agent's terminal shows failed reports. Wait a few seconds and reload the dashboard: the chart has no gap.

A good order for reading the code: [index.ts](apps/agent/src/index.ts) → [ingest.controller.ts](apps/backend/src/ingest/ingest.controller.ts) → [reports.service.ts](apps/backend/src/ingest/reports.service.ts) → [alerts.service.ts](apps/backend/src/alerts/alerts.service.ts) → [dashboard-home.tsx](apps/frontend/src/pages/dashboard-home.tsx). These five files show most of the system.
