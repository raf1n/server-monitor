import { advance, IncidentSample, IncidentState } from './metric-incident';

const MIN = 60_000;
const sample = (timestamp: number, value: number, over: Partial<IncidentSample> = {}) => ({
  timestamp,
  value,
  warn: 70,
  critical: 85,
  sustainMs: 3 * MIN,
  recoverMs: 3 * MIN,
  maxGapMs: MIN,
  ...over,
});

/** Feeds one sample every 30s and collects the events. */
function run(values: number[], over: Partial<IncidentSample> = {}) {
  let state: IncidentState | null = null;
  const events: Array<{ at: number; type: string; level?: string }> = [];
  values.forEach((value, i) => {
    const r = advance(state, sample(i * 30_000, value, over));
    state = r.state;
    if (r.event) {
      events.push({
        at: i,
        type: r.event.type,
        ...(r.event.type === 'fire' ? { level: r.event.level } : {}),
      });
    }
  });
  return events;
}

const n = (count: number, value: number) => Array<number>(count).fill(value);

describe('advance', () => {
  it('ignores a spike shorter than the sustain window', () => {
    expect(run([...n(6, 95), ...n(20, 10)])).toEqual([]);
  });

  it('fires once after three sustained minutes and stays silent while it lasts', () => {
    expect(run(n(60, 95))).toEqual([{ at: 6, type: 'fire', level: 'critical' }]);
  });

  it('escalates from warning to critical once', () => {
    expect(run([...n(8, 75), ...n(20, 95)])).toEqual([
      { at: 6, type: 'fire', level: 'warning' },
      { at: 14, type: 'fire', level: 'critical' },
    ]);
  });

  it('fires a warning when the value swings between warning and critical', () => {
    expect(run([75, 95, 75, 95, 75, 95, 75, 95])).toEqual([
      { at: 6, type: 'fire', level: 'warning' },
    ]);
  });

  it('resolves after three minutes below the threshold, with the incident length', () => {
    let state: IncidentState | null = null;
    let last;
    [...n(10, 95), ...n(7, 10)].forEach((v, i) => {
      last = advance(state, sample(i * 30_000, v));
      state = last.state;
    });
    // Over the threshold from 0:00, below it from 5:00.
    expect(last!.event).toEqual({ type: 'resolve', durationMs: 5 * MIN });
  });

  it('does not resolve on a short dip', () => {
    expect(run([...n(8, 95), ...n(3, 10), ...n(8, 95)])).toHaveLength(1);
  });

  it('fires at once with a zero sustain window and no warning level', () => {
    expect(run([89, 91, 92], { warn: null, critical: 90, sustainMs: 0 })).toEqual([
      { at: 1, type: 'fire', level: 'critical' },
    ]);
  });

  it('does not count silence as time spent over the threshold', () => {
    const first = advance(null, sample(0, 95));
    expect(advance(first.state, sample(10 * MIN, 95)).event).toBeNull();
  });

  it('ignores samples older than the last one', () => {
    const first = advance(null, sample(10 * MIN, 10));
    const late = advance(first.state, sample(0, 95));
    expect(late.event).toBeNull();
    expect(late.state).toEqual(first.state);
  });
});
