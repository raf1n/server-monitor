import type { ProcessInfo } from '@server-monitor/shared';
import { Pm2State, watchPm2 } from './pm2-watch';

const MINUTE = 60_000;
const app = (restarts: number, status: ProcessInfo['status'] = 'online', instance = 0) =>
  ({ id: `pm2-api-${instance}`, name: 'api', source: 'pm2', restarts, status }) as ProcessInfo;

/** Feeds one report per minute, and returns the event types of each. */
function run(reports: ProcessInfo[][], complete = true): string[][] {
  let state: Pm2State = {};
  return reports.map((processes, i) => {
    const result = watchPm2(state, processes, i * MINUTE, complete);
    state = result.state;
    return result.events.map((e) => e.type);
  });
}

describe('watchPm2', () => {
  it('stays quiet for old restarts and a normal deploy', () => {
    expect(run([[app(40)], [app(41)], [app(42)]])).toEqual([[], [], []]);
  });

  it('announces a restart loop once, and again when the app is stable', () => {
    const reports = [0, 2, 4, 6, 6, 6, 6, 6, 6, 6, 6, 6].map((n) => [app(n)]);
    const events = run(reports);
    expect(events.flat()).toEqual(['restarting', 'stable']);
    expect(events[2]).toEqual(['restarting']);
  });

  it('announces a crash once while PM2 keeps retrying', () => {
    const events = run([[app(0)], [app(1, 'errored')], [app(1)], [app(2, 'errored')]]);
    expect(events).toEqual([[], ['crashed'], [], []]);
  });

  it('counts the reload of a cluster as one restart', () => {
    const cluster = (n: number) => [0, 1, 2, 3].map((i) => app(n, 'online', i));
    expect(run([cluster(0), cluster(1)]).flat()).toEqual([]);
  });

  it('says nothing when an app is stopped on purpose or its counter is reset', () => {
    expect(run([[app(9)], [app(0)], [app(0, 'stopped')]]).flat()).toEqual([]);
  });

  it('forgets removed apps only when the whole list could be read', () => {
    const { state } = watchPm2({}, [app(1)], 0, true);
    expect(watchPm2(state, [], 1, true).state).toEqual({});
    expect(watchPm2(state, [], 1, false).state).toEqual(state);
  });
});
