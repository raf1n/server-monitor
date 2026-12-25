import type { SiteCheckEntity } from '../database/entities/site-check.entity';
import type { ProbeResult } from './probe';
import { SiteChecksService } from './site-checks.service';

const START = new Date('2026-12-25T12:00:00Z');
const works: ProbeResult = { error: null, responseMs: 50, certExpiresAt: null };
const fails: ProbeResult = { ...works, error: 'it answered with error 503' };

function setup() {
  let site = {
    id: '1',
    url: 'https://shop.example/',
    status: 'pending',
    failures: 0,
    downSince: null,
    certExpiresAt: null,
    certAlert: null,
  } as SiteCheckEntity;
  const raise = jest.fn<Promise<object>, [{ title: string; severity: string; message: string }]>(
    async () => ({}),
  );
  const repo = {
    update: async (_id: string, change: Partial<SiteCheckEntity>) => {
      site = { ...site, ...change };
    },
  };
  const service = new SiteChecksService(repo as never, { raise } as never);
  let minute = 0;
  return {
    raise,
    record: (result: ProbeResult) =>
      service.record(site, result, new Date(START.getTime() + minute++ * 60_000)),
    alerts: () => raise.mock.calls.map(([a]) => `${a.severity}: ${a.title}`),
    site: () => site,
  };
}

const expiresIn = (days: number): ProbeResult => ({
  ...works,
  certExpiresAt: new Date(START.getTime() + days * 86_400_000 + 3_600_000),
});

describe('SiteChecksService', () => {
  it('ignores one failure, then alerts once for an outage and once when it ends', async () => {
    const t = setup();
    for (const r of [works, fails, works, fails, fails, fails, works, works]) await t.record(r);
    expect(t.alerts()).toEqual(['critical: shop.example is down', 'info: shop.example is back']);
    expect(t.raise.mock.calls[0][0].message).toContain('it answered with error 503');
    expect(t.site()).toMatchObject({ status: 'up', failures: 0, downSince: null });
  });

  it('alerts again when saving the alert failed', async () => {
    const t = setup();
    await t.record(fails);
    t.raise.mockRejectedValueOnce(new Error('db down'));
    await expect(t.record(fails)).rejects.toThrow('db down');
    expect(t.site().status).toBe('pending');
    await t.record(fails);
    expect(t.site().status).toBe('down');
  });

  it('warns once at 14 days and once at 3 days, and starts over after renewal', async () => {
    const t = setup();
    for (const days of [30, 14, 13, 3, 2, 80, 10]) await t.record(expiresIn(days));
    expect(t.alerts()).toEqual([
      'warning: SSL certificate of shop.example expires in 14 days',
      'critical: SSL certificate of shop.example expires in 3 days',
      'warning: SSL certificate of shop.example expires in 10 days',
    ]);
  });

  it('keeps the certificate date while the site is unreachable', async () => {
    const t = setup();
    await t.record(expiresIn(30));
    await t.record(fails);
    expect(t.site().certExpiresAt).toEqual(expiresIn(30).certExpiresAt);
  });
});
