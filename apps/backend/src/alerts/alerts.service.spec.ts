import { AlertsService, MetricSample } from './alerts.service';

const MIN = 60_000;

function setup() {
  const store = new Map<string, string>();
  const redis = {
    get: jest.fn(async (k: string) => store.get(k) ?? null),
    set: jest.fn(async (k: string, v: string) => {
      store.set(k, String(v));
      return 'OK';
    }),
  };
  const repo = {
    create: jest.fn((x) => x),
    save: jest.fn(async (x) => ({ id: 'a1', ...x })),
  };
  const settings = {
    get: jest.fn(async (): Promise<string | null> => null),
    getWithFallback: jest.fn(async (): Promise<string | null> => null),
  };
  const notifications = { dispatchFromAlert: jest.fn(async () => undefined) };
  const gateway = { emitAlert: jest.fn() };
  const service = new AlertsService(
    repo as never,
    redis as never,
    settings as never,
    notifications as never,
    gateway as never,
  );
  const feed = async (from: number, to: number, over: Partial<MetricSample>) => {
    for (let t = from; t <= to; t += 30_000) {
      await service.evaluateMetrics({
        serverId: 's1',
        name: 'web-1',
        timestamp: t,
        intervalMs: 30_000,
        cpu: 10,
        memory: 10,
        disk: 10,
        ...over,
      });
    }
  };
  return { service, repo, notifications, gateway, settings, store, feed };
}

describe('AlertsService.evaluateMetrics', () => {
  it('sends one alert for sustained CPU and one when it recovers', async () => {
    const t = setup();
    await t.feed(0, 10 * MIN, { cpu: 95 });
    expect(t.repo.save).toHaveBeenCalledTimes(1);
    expect(t.repo.save.mock.calls[0][0]).toMatchObject({
      serverId: 's1',
      severity: 'critical',
      title: 'High CPU usage on web-1',
    });

    await t.feed(10.5 * MIN, 15 * MIN, { cpu: 5 });
    expect(t.repo.save).toHaveBeenCalledTimes(2);
    expect(t.repo.save.mock.calls[1][0]).toMatchObject({
      severity: 'info',
      title: 'CPU usage back to normal on web-1',
    });
    expect(t.notifications.dispatchFromAlert).toHaveBeenCalledTimes(2);
    expect(t.gateway.emitAlert).toHaveBeenCalledTimes(2);
  });

  it('alerts on disk at once', async () => {
    const t = setup();
    await t.feed(0, 0, { disk: 96 });
    expect(t.repo.save.mock.calls[0][0]).toMatchObject({ title: 'Disk almost full on web-1' });
  });

  it('retries on the next sample when saving the alert fails', async () => {
    const t = setup();
    t.repo.save.mockRejectedValueOnce(new Error('db down'));
    await t.feed(0, 0, { disk: 96 });
    expect(t.notifications.dispatchFromAlert).not.toHaveBeenCalled();
    await t.feed(30_000, 30_000, { disk: 96 });
    expect(t.notifications.dispatchFromAlert).toHaveBeenCalledTimes(1);
  });

  it('uses the configured sustain window', async () => {
    const t = setup();
    t.settings.getWithFallback.mockImplementation((async (key: string) =>
      key === 'alert.sustain.minutes' ? '1' : null) as never);
    await t.feed(0, MIN, { cpu: 95 });
    expect(t.repo.save).toHaveBeenCalledTimes(1);
  });
});
