import { ServersService } from './servers.service';

function setup(existing: unknown = null) {
  const repo = {
    findOneBy: jest.fn(async () => existing),
    update: jest.fn(async () => ({ affected: 1 })),
    insert: jest.fn(async () => undefined),
    find: jest.fn(async () => [{ id: 's1', name: 'web-1', status: 'online' }]),
  };
  return { repo, service: new ServersService(repo as never) };
}

describe('ServersService', () => {
  it('uses the database again as soon as it is back', async () => {
    const t = setup();
    t.repo.findOneBy.mockRejectedValueOnce(new Error('db down'));
    await t.service.register('s1');
    expect(t.repo.insert).not.toHaveBeenCalled();

    await t.service.register('s1');
    expect(t.repo.insert).toHaveBeenCalledTimes(1);
    expect(await t.service.getAll()).toHaveLength(1);
  });

  it('reports how long an offline server was away', async () => {
    const t = setup({
      id: 's1',
      name: 'web-1',
      status: 'offline',
      lastSeen: new Date(Date.now() - 360_000),
    });
    const { recoveredAfterMs } = await t.service.register('s1');
    expect(recoveredAfterMs).toBeGreaterThanOrEqual(360_000);
    expect(recoveredAfterMs).toBeLessThan(365_000);
  });

  it('reports no recovery for a server that was online', async () => {
    const t = setup({ id: 's1', status: 'online', lastSeen: new Date() });
    expect((await t.service.register('s1')).recoveredAfterMs).toBeNull();
  });
});

describe('ServersService management', () => {
  it('shows the label instead of the name, also in alerts', async () => {
    const t = setup({ id: 's1', name: 'vps-1', label: 'Shop', status: 'online' });
    t.repo.find.mockResolvedValueOnce([
      { id: 's1', name: 'vps-1', label: 'Shop', status: 'online' } as never,
    ]);
    expect((await t.service.getAll())[0]).toMatchObject({ name: 'Shop', label: 'Shop' });
    expect((await t.service.register('s1', 'h', 'vps-1')).name).toBe('Shop');
    // The agent's own name is kept, for when the label is removed.
    expect(t.repo.update).toHaveBeenCalledWith(
      's1',
      expect.objectContaining({ name: 'vps-1' }),
    );
  });

  it('shows any status but online as offline', async () => {
    const t = setup();
    t.repo.find.mockResolvedValueOnce([
      { id: 's1', name: 'a', status: 'online' } as never,
      { id: 's2', name: 'b', status: 'degraded' } as never,
    ]);
    expect((await t.service.getAll()).map((s) => s.status)).toEqual(['online', 'offline']);
  });

  it('does not touch a disabled server when it reports', async () => {
    const t = setup({ id: 's1', name: 'web-1', disabled: true, status: 'online' });
    expect(await t.service.register('s1')).toMatchObject({ disabled: true });
    expect(t.repo.update).not.toHaveBeenCalled();
  });

  it('removes a label that is empty, and leaves the rest alone', async () => {
    const t = setup();
    await t.service.update('s1', { label: '  ' });
    expect(t.repo.update).toHaveBeenCalledWith('s1', { label: null });
  });

  it('gives a server time to report after it is enabled', async () => {
    const t = setup();
    await t.service.update('s1', { disabled: false });
    expect(t.repo.update).toHaveBeenCalledWith('s1', {
      disabled: false,
      status: 'online',
      lastSeen: expect.any(Date),
    });
  });

  it('deletes a server with its data and revokes its keys', async () => {
    const t = setup();
    const db = {
      delete: jest.fn<Promise<{ affected: number }>, unknown[]>(async () => ({ affected: 1 })),
      update: jest.fn(),
      query: jest.fn(),
    };
    Object.assign(t.repo, {
      manager: { transaction: (run: (m: typeof db) => Promise<void>) => run(db) },
    });
    await t.service.remove('s1');
    expect(db.delete.mock.calls.map(([entity]) => (entity as { name: string }).name)).toEqual([
      'ServerEntity',
      'MetricSnapshotEntity',
      'AlertEntity',
      'NotificationEntity',
      'SettingsEntity',
    ]);
    expect(db.update).toHaveBeenCalledWith(
      expect.anything(),
      { serverId: 's1' },
      { revoked: true },
    );

    db.delete.mockResolvedValueOnce({ affected: 0 });
    await expect(t.service.remove('unknown')).rejects.toThrow('Server not found');
  });
});

describe('ServersService.findSilent', () => {
  const now = new Date('2026-12-25T12:00:00Z');
  const ago = (s: number) => new Date(now.getTime() - s * 1000);

  function sweep(server: { lastSeen: Date; intervalMs?: number }, since = ago(3600)) {
    const t = setup();
    const findBy = jest.fn(async () => [{ id: 's1', name: 'web-1', ...server }]);
    Object.assign(t.repo, { findBy });
    return t.service.findSilent(since, now);
  }

  it('returns a server that missed three reports', async () => {
    expect(await sweep({ lastSeen: ago(61), intervalMs: 10_000 })).toHaveLength(1);
  });

  it('gives slow-reporting servers more time', async () => {
    expect(await sweep({ lastSeen: ago(170), intervalMs: 60_000 })).toEqual([]);
  });

  it('does not blame servers for silence while the backend was not watching', async () => {
    expect(await sweep({ lastSeen: ago(3000), intervalMs: 10_000 }, ago(15))).toEqual([]);
  });
});
