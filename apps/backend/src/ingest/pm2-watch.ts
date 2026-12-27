import type { ProcessInfo } from '@server-monitor/shared';

const WINDOW_MS = 5 * 60_000;
const MAX_RESTARTS = 3;

export interface Pm2AppState {
  /** Restart counter of each instance. A cluster has several. */
  counts: Record<string, number>;
  restarts: { at: number; count: number }[];
  /** Set while a problem was announced and the app is not stable again. */
  openSince?: number;
  lastTroubleAt?: number;
}

export type Pm2State = Record<string, Pm2AppState>;

export interface Pm2Event {
  type: 'crashed' | 'restarting' | 'stable';
  app: string;
  restarts: number;
  durationMs: number;
}

/**
 * Compares the PM2 apps in a report with what was seen before. A restart or two, as in a
 * deploy, is normal. `complete` is false when some apps could not be read.
 */
export function watchPm2(
  previous: Pm2State,
  processes: ProcessInfo[],
  now: number,
  complete: boolean,
): { state: Pm2State; events: Pm2Event[] } {
  const apps = new Map<string, ProcessInfo[]>();
  for (const p of processes) {
    if (p.source !== 'pm2') continue;
    const key = p.id.replace(/-\d+$/, '');
    apps.set(key, [...(apps.get(key) ?? []), p]);
  }

  const state: Pm2State = complete ? {} : { ...previous };
  const events: Pm2Event[] = [];

  for (const [key, instances] of apps) {
    const before = previous[key];
    // The highest of all instances: reloading a cluster of 8 is one restart, not 8.
    const added = Math.max(
      0,
      ...instances.map((p) => p.restarts - (before?.counts[p.id] ?? p.restarts)),
    );
    const restarts = (before?.restarts ?? []).filter((r) => r.at > now - WINDOW_MS);
    if (added > 0) restarts.push({ at: now, count: added });
    const recent = restarts.reduce((sum, r) => sum + r.count, 0);

    const next: Pm2AppState = {
      counts: Object.fromEntries(instances.map((p) => [p.id, p.restarts])),
      restarts,
      openSince: before?.openSince,
      lastTroubleAt: before?.lastTroubleAt,
    };
    const event = (type: Pm2Event['type'], durationMs = 0) =>
      events.push({ type, app: instances[0].name, restarts: recent, durationMs });

    const crashed = instances.some((p) => p.status === 'errored');
    if (crashed || recent >= MAX_RESTARTS) {
      if (next.openSince === undefined) {
        event(crashed ? 'crashed' : 'restarting');
        next.openSince = now;
      }
      next.lastTroubleAt = now;
    } else if (next.openSince !== undefined) {
      if (instances.every((p) => p.status === 'stopped')) {
        // Someone stopped it, so there is nothing left to announce.
        next.openSince = undefined;
      } else if (now - (next.lastTroubleAt ?? now) >= WINDOW_MS) {
        event('stable', now - next.openSince);
        next.openSince = undefined;
      }
    }
    state[key] = next;
  }
  return { state, events };
}
