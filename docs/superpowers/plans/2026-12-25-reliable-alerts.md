# Reliable Alerts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Alerts that fire when they should, reach the user, and stay quiet otherwise.
**Architecture:** Metric incidents are a pure state machine persisted in Redis per server. Availability is a periodic atomic SQL sweep plus recovery detection on ingest. Charts aggregate in SQL.
**Tech Stack:** NestJS 11, TypeORM, ioredis, nodemailer, Jest (backend), Vitest (frontend).
**Spec:** docs/superpowers/specs/2026-12-25-reliable-alerts-design.md

## Global Constraints
- Offline after `max(60s, 3 x interval)`; unknown interval counts as 60s.
- Sustain window 3 minutes for CPU/memory, 0 for disk; recovery window 3 minutes for all.
- Backend single quotes, frontend double quotes.

## Review Focus
- Backend restarts after long downtime: no mass "down" alerts (Task 2).
- Saving an alert fails: it is retried on the next sample or sweep (Tasks 1, 2).
- Agent flushes buffered or out-of-order samples: no duplicate or false alerts (Task 1).
- Server name contains `_` or `*`: Telegram still delivers (Task 3).
- 24h chart left open: live points do not push out history (Task 4).

### Task 1: Metric incidents
- Create `apps/backend/src/alerts/metric-incident.ts` (+ `.spec.ts`): `advance(prev: IncidentState | null, sample: IncidentSample): { state: IncidentState; event: IncidentEvent | null }`
- Modify `alerts.service.ts`: `raise(input): Promise<AlertEntity>`; `evaluateMetrics(sample: MetricSample): Promise<void>`
- [x] Failing tests, implement, pass

### Task 2: Down/recovery and self-healing
- Create `servers/offline-threshold.ts`: `offlineAfterMs(intervalMs?: number | null): number`
- Modify `servers.service.ts`: `register(...): Promise<{ recoveredAfterMs: number | null }>`, `findSilent(observingSince, now): Promise<ServerEntity[]>`, `markOffline(id): Promise<void>`
- Create `availability/availability.service.ts`: `sweep(now?: Date): Promise<void>` every 15s
- [x] Failing tests, implement, pass

### Task 3: Channels
- Modify delivery (SMTP, timeouts, Telegram token from settings, plain-text Telegram)
- Add `POST /api/notifications/test { type, destination?, botToken?, serverId? } -> { success, error? }`
- Fix frontend save names; migration for old names; "Send test" buttons; env docs and compose
- [x] Failing tests, implement, pass

### Task 4: Charts
- `METRIC_RANGES` in `dtos/servers.dto.ts`; aggregate query in `servers.controller.ts`
- Frontend `7d` range; live append respects bucket size
- [x] Failing tests, implement, pass

### Task 5: Dependencies, docs, end-to-end check
- [x] Patch vulnerable packages; run typecheck, lint, tests, builds, audit
- [x] Run backend against throwaway Postgres and Redis; exercise down, recovery, sustain, email, charts
