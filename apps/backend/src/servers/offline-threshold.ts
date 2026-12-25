const DEFAULT_INTERVAL_MS = 60_000;
const MIN_OFFLINE_MS = 60_000;
const MISSED_REPORTS = 3;

/** How long a server may stay silent before it counts as offline. */
export function offlineAfterMs(intervalMs?: number | null): number {
  const interval = intervalMs && intervalMs > 0 ? intervalMs : DEFAULT_INTERVAL_MS;
  return Math.max(MIN_OFFLINE_MS, interval * MISSED_REPORTS);
}
