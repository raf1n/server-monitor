import { readReport } from './report';

describe('readReport', () => {
  it.each([
    { serverId: undefined },
    { serverId: '' },
    { serverId: 5 },
    { host: {} },
    { cpu: 101 },
    { cpu: '50' },
    { memoryUsed: -1 },
    { uptime: Infinity },
  ])('refuses %j', (changes) => {
    expect(() => readReport({ serverId: 's1', ...changes })).toThrow();
  });

  it('fills in what is missing, and drops what it does not know', () => {
    const report = readReport({ serverId: 's1', cpu: null, processes: 'x', history: [1], evil: 1 });
    expect(report).toMatchObject({ cpu: 0, processes: [], ports: [], loadAvg: [0, 0, 0] });
    expect(report).not.toHaveProperty('evil');
    expect(report).not.toHaveProperty('history');
  });

  it('keeps the time of a late report, unless the clock must be wrong', () => {
    const now = Date.now();
    const time = (timestamp: unknown) => readReport({ serverId: 's1', timestamp }).timestamp;
    expect(time(now - 30 * 60_000)).toBe(now - 30 * 60_000);
    for (const wrong of [now + 3_600_000, 0, undefined, 'x'])
      expect(Math.abs(time(wrong) - now)).toBeLessThan(5_000);
  });
});
