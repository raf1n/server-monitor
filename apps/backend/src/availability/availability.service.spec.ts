import { AvailabilityService } from './availability.service';

const down = { id: 's1', name: 'web-1', lastSeen: new Date('2026-12-25T14:02:30Z') };

function setup() {
  const servers = {
    findSilent: jest.fn<Promise<(typeof down)[]>, [Date, Date]>(async () => [down]),
    markOffline: jest.fn(async () => undefined),
  };
  const alerts = { raise: jest.fn(async () => ({})) };
  const redis = { status: 'ready' };
  const service = new AvailabilityService(servers as never, alerts as never, redis as never);
  return { service, servers, alerts, redis };
}

describe('AvailabilityService', () => {
  it('raises a critical alert for a server that went down', async () => {
    const t = setup();
    await t.service.sweep(new Date('2026-12-25T14:03:40Z'));
    expect(t.alerts.raise).toHaveBeenCalledWith(
      expect.objectContaining({
        serverId: 's1',
        severity: 'critical',
        title: 'web-1 is down',
        message: 'web-1 stopped reporting. Last seen 2026-12-25 14:02 UTC.',
      }),
    );
  });

  it('leaves the server online when the alert could not be saved, so the next sweep retries', async () => {
    const t = setup();
    t.alerts.raise.mockRejectedValueOnce(new Error('db down'));
    await t.service.sweep();
    expect(t.servers.markOffline).not.toHaveBeenCalled();
    await t.service.sweep();
    expect(t.servers.markOffline).toHaveBeenCalledWith('s1');
  });

  it('starts observing afresh after a Redis outage', async () => {
    const t = setup();
    const outage = new Date(Date.now() + 60_000);
    t.redis.status = 'reconnecting';
    await t.service.sweep(outage);
    expect(t.servers.findSilent).not.toHaveBeenCalled();
    t.redis.status = 'ready';
    await t.service.sweep(new Date(outage.getTime() + 15_000));
    expect(t.servers.findSilent.mock.calls[0][0]).toEqual(outage);
  });

  it('starts observing afresh after a database outage', async () => {
    const t = setup();
    const outage = new Date(Date.now() + 60_000);
    t.servers.findSilent.mockRejectedValueOnce(new Error('gone'));
    await t.service.sweep(outage);
    await t.service.sweep(new Date(outage.getTime() + 15_000));
    expect(t.servers.findSilent.mock.calls[1][0]).toEqual(outage);
  });

  it('announces recovery with the time spent down', async () => {
    const t = setup();
    await t.service.announceRecovery('s1', 'web-1', 6 * 60_000 + 5_000);
    expect(t.alerts.raise).toHaveBeenCalledWith(
      expect.objectContaining({
        severity: 'info',
        title: 'web-1 is back',
        message: 'web-1 is reporting again after 6 minutes.',
      }),
    );
  });
});
