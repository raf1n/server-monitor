import { buildMetricsIngestJob } from '../ingest/ingest.types';
import { MetricsProcessor } from './metrics.processor';

const report = {
  serverId: 's1',
  timestamp: Date.now(),
  cpu: 12,
  processes: [{ id: '1', name: 'nginx' }],
  history: [{ timestamp: 1, cpu: 12 }],
  alerts: [],
};

describe('MetricsProcessor', () => {
  it('stores each report once and publishes it once', async () => {
    const values = jest.fn();
    const insert = {
      insert: () => insert,
      into: () => insert,
      values,
      orIgnore: () => insert,
      execute: jest.fn(),
    };
    values.mockReturnValue(insert);
    const redis = { publish: jest.fn<Promise<number>, [string, string]>(async () => 1) };
    const servers = { register: async () => ({ name: 's1', recoveredAfterMs: null }) };
    const processor = new MetricsProcessor(
      redis as never,
      servers as never,
      { createQueryBuilder: () => insert } as never,
    );

    await processor.process({
      data: buildMetricsIngestJob({ serverId: 's1', timestamp: report.timestamp, cpu: 12 }, report),
    } as never);

    const row = values.mock.calls[0][0];
    expect(row.processes).toEqual(report.processes);
    expect(row).not.toHaveProperty('raw');
    expect(row).not.toHaveProperty('history');
    expect(row).not.toHaveProperty('alerts');

    // Dashboards draw the live chart point from history.
    const live = JSON.parse(redis.publish.mock.calls[0][1]);
    expect(live.history).toEqual(report.history);
    expect(live).not.toHaveProperty('raw');
  });

  it('drops the reports of a disabled server', async () => {
    const redis = { publish: jest.fn() };
    const createQueryBuilder = jest.fn();
    const alerts = { evaluateMetrics: jest.fn() };
    const processor = new MetricsProcessor(
      redis as never,
      { register: async () => ({ name: 's1', recoveredAfterMs: null, disabled: true }) } as never,
      { createQueryBuilder } as never,
      alerts as never,
    );
    await processor.process({ data: buildMetricsIngestJob({ serverId: 's1' }, report) } as never);

    expect(createQueryBuilder).not.toHaveBeenCalled();
    expect(alerts.evaluateMetrics).not.toHaveBeenCalled();
    expect(redis.publish).not.toHaveBeenCalled();
  });

  it.each([
    ['Exited (1) 2 seconds ago', 1],
    ['Exited (137) 2 seconds ago', 1],
    ['Exited (0) 2 seconds ago', 0],
    ['Exited (143) 2 seconds ago', 0],
  ])('for a container that went from running to "%s" raises %i alerts', async (status, count) => {
    const raise = jest.fn();
    const redis = {
      publish: jest.fn(),
      get: async (key: string) => (key.startsWith('container:') ? 'running' : null),
      set: jest.fn(),
    };
    const processor = new MetricsProcessor(
      redis as never,
      { register: async () => ({ name: 's1', recoveredAfterMs: null }) } as never,
      undefined,
      { evaluateMetrics: jest.fn(), raise } as never,
    );
    const containers = [{ id: 'c1', name: 'web', image: 'nginx', state: 'exited', status }];

    await processor.process({
      data: buildMetricsIngestJob({ serverId: 's1' }, { containers }),
    } as never);

    expect(raise).toHaveBeenCalledTimes(count);
  });
});
