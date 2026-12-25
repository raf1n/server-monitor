# Reliable alerts design

Status: approved 2026-12-25 (approach and scope approved in conversation).

## Intent
The monitor must tell its owner when a server is in trouble, and be believed when it does.

## Goals
1. **Down and recovery alerts.** "web-1 is down, last seen 14:02 UTC", then "web-1 is back after 6 minutes".
   A server counts as down after 3 missed reports, and never sooner than 60 seconds.
2. **Less noise.** CPU and memory alert after 3 continuous minutes over the threshold. Disk alerts at once.
   One message per incident, and one when it ends (3 continuous minutes below the threshold).
   Warning can escalate to critical once.
3. **Working channels.** Email is sent over SMTP. Channel addresses saved in Settings are used (today they are
   saved under names the sender never reads). Each channel has a "Send test" button.
4. **Self-healing.** Server status saving resumes by itself after a database failure.
5. **Correct charts.** 24h covers the whole day; a 7-day view is added.
6. **Safer base.** Patched dependencies; tests for alerts, status, channels and charts.

## Non-goals
Visual redesign, major framework upgrades, new channels, per-alert mute schedules.

## Anti-goals
- A backend, database or Redis outage must not produce a "down" alert for every server.
- An alert must not be lost because saving it failed once.

## Approaches
- **Chosen: extend the existing worker and Redis state.** Small change, no new services.
- TimescaleDB continuous aggregates for charts: faster at large scale, but needs schema work and backfill.
- External alerting (Prometheus/Alertmanager): mature, but replaces much of this product.

## Calls made by the builder
- `alert.sustain.minutes` (default 3) replaces `alert.cooldown`: with one message per incident a cooldown has no job.
- Recovery messages have severity `info`.
- "Send test" uses the values on the page, so a channel can be checked before saving.
- SMTP server details are environment variables; the recipient address stays in Settings.
- Notification values already saved under the old names are migrated, so those channels start working on upgrade.
- Chart points are averages over fixed time buckets.
- Simplified after feedback that the system is over-engineered: the worker handles one report at a time, so alert
  state needs no locking. This assumes one backend instance, which is what the compose files run.
