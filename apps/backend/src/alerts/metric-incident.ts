export type IncidentLevel = 'warning' | 'critical';

export interface IncidentSample {
  timestamp: number;
  value: number;
  /** Null when the metric has no warning level. */
  warn: number | null;
  critical: number;
  /** How long the value must stay over a threshold before it fires. */
  sustainMs: number;
  /** How long the value must stay below the lowest threshold before it resolves. */
  recoverMs: number;
  /** Silence longer than this restarts the sustain and recover windows. */
  maxGapMs: number;
}

export interface IncidentState {
  at: number;
  warnSince: number | null;
  criticalSince: number | null;
  belowSince: number | null;
  active: IncidentLevel | null;
  startedAt: number | null;
}

export type IncidentEvent =
  | { type: 'fire'; level: IncidentLevel }
  | { type: 'resolve'; durationMs: number };

const INITIAL: IncidentState = {
  at: Number.NEGATIVE_INFINITY,
  warnSince: null,
  criticalSince: null,
  belowSince: null,
  active: null,
  startedAt: null,
};

/**
 * Advances one metric's incident by one sample. Each incident produces at most
 * one warning, one escalation to critical, and one resolve event.
 */
export function advance(
  prev: IncidentState | null,
  sample: IncidentSample,
): { state: IncidentState; event: IncidentEvent | null } {
  const before = prev ?? INITIAL;
  const { timestamp: t, value, critical, sustainMs, recoverMs } = sample;

  // Agents resend buffered samples, so late and repeated ones are expected.
  if (prev && t <= prev.at) return { state: prev, event: null };

  const gap = t - before.at > sample.maxGapMs;
  const since = (holds: boolean, start: number | null) =>
    holds ? (gap ? t : (start ?? t)) : null;

  const warn = sample.warn !== null && sample.warn < critical ? sample.warn : critical;
  const state: IncidentState = {
    ...before,
    at: t,
    warnSince: since(value > warn, before.warnSince),
    criticalSince: since(value > critical, before.criticalSince),
    belowSince: since(value <= warn, before.belowSince),
  };

  if (
    state.criticalSince !== null &&
    state.active !== 'critical' &&
    t - state.criticalSince >= sustainMs
  ) {
    state.startedAt ??= state.warnSince;
    state.active = 'critical';
    return { state, event: { type: 'fire', level: 'critical' } };
  }

  if (
    warn < critical &&
    state.warnSince !== null &&
    state.active === null &&
    t - state.warnSince >= sustainMs
  ) {
    state.startedAt = state.warnSince;
    state.active = 'warning';
    return { state, event: { type: 'fire', level: 'warning' } };
  }

  if (state.active && state.belowSince !== null && t - state.belowSince >= recoverMs) {
    const durationMs = state.belowSince - (state.startedAt ?? state.belowSince);
    state.active = null;
    state.startedAt = null;
    return { state, event: { type: 'resolve', durationMs } };
  }

  return { state, event: null };
}
