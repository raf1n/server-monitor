import type { ServerStats } from '@server-monitor/shared';
import { QueryFailedError } from 'typeorm';
import { readReport } from './report';
import { ReportsService } from './reports.service';

const report = (changes: object = {}) => readReport({ serverId: 's1', cpu: 12, ...changes });

function setup({ disabled = false, stored = null as string | null } = {}) {
  const execute = jest.fn(async () => undefined);
  const insert = { insert: () => insert, values: jest.fn(), orIgnore: () => insert, execute };
  insert.values.mockReturnValue(insert);
  const get = async (key: string) => (key.startsWith('container:') ? stored : null);
  const alerts = { evaluateMetrics: jest.fn(), raise: jest.fn() };
  const emitStats = jest.fn<void, [ServerStats]>();
  const service = new ReportsService(
    { get, set: jest.fn() } as never,
    { createQueryBuilder: () => insert } as never,
    { register: async () => ({ name: 's1', recoveredAfterMs: null, disabled }) } as never,
    alerts as never,
    {} as never,
    { emitStats } as never,
  );
  return { service, execute, alerts, emitStats };
}

const databaseError = (code: string) =>
  new QueryFailedError('INSERT', [], Object.assign(new Error('no'), { code }));

describe('ReportsService', () => {
  it('saves a report, checks it for alerts and shows it', async () => {
    const t = setup();
    const sent = report();
    await t.service.handle(sent);
    expect(t.execute).toHaveBeenCalledTimes(1);
    expect(t.alerts.evaluateMetrics).toHaveBeenCalledTimes(1);
    expect(t.emitStats).toHaveBeenCalledWith(sent);
  });

  it('ignores the reports of a disabled server', async () => {
    const t = setup({ disabled: true });
    await t.service.handle(report());
    expect(t.execute).not.toHaveBeenCalled();
    expect(t.alerts.evaluateMetrics).not.toHaveBeenCalled();
    expect(t.emitStats).not.toHaveBeenCalled();
  });

  it('fails when the database is away, and handles the next report', async () => {
    const t = setup();
    t.execute.mockRejectedValueOnce(databaseError('57P01'));
    const failed = t.service.handle(report());
    const next = t.service.handle(report());
    await expect(failed).rejects.toThrow(QueryFailedError);
    await next;
    expect(t.emitStats).toHaveBeenCalledTimes(1);
  });

  it('refuses a report that can never be saved, so that the agent drops it', async () => {
    const t = setup();
    t.execute.mockRejectedValueOnce(databaseError('22P05'));
    await expect(t.service.handle(report())).rejects.toMatchObject({ status: 400 });
  });

  it('handles the reports of one server one at a time, and other servers meanwhile', async () => {
    const t = setup();
    let finish = () => {};
    t.execute.mockReturnValueOnce(new Promise((resolve) => (finish = () => resolve(undefined))));
    const first = t.service.handle(report({ cpu: 1 }));
    const second = t.service.handle(report({ cpu: 2 }));
    await t.service.handle(report({ serverId: 's2', cpu: 3 }));
    expect(t.emitStats.mock.calls.map(([r]) => r.cpu)).toEqual([3]);
    finish();
    await Promise.all([first, second]);
    expect(t.emitStats.mock.calls.map(([r]) => r.cpu)).toEqual([3, 1, 2]);
  });

  it.each([
    ['Exited (1) 2 seconds ago', 1],
    ['Exited (137) 2 seconds ago', 1],
    ['Exited (0) 2 seconds ago', 0],
    ['Exited (143) 2 seconds ago', 0],
  ])('for a container that went from running to "%s" raises %i alerts', async (status, count) => {
    const t = setup({ stored: 'running' });
    const containers = [{ id: 'c1', name: 'web', image: 'nginx', state: 'exited', status }];
    await t.service.handle(report({ containers }));
    expect(t.alerts.raise).toHaveBeenCalledTimes(count);
  });
});
