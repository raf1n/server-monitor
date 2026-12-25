import { ServersController } from './servers.controller';

const row = {
  id: 'x',
  serverId: 's1',
  timestamp: new Date(5_000),
  cpu: 12,
  mounts: [{ mount: '/' }],
  processes: [{ id: '1' }],
  containers: null,
  ports: [{ localPort: 80 }],
};
const controller = (found: unknown) =>
  new ServersController({} as never, { findOne: async () => found } as never);

describe('ServersController', () => {
  it('builds the latest stats from the stored columns', async () => {
    expect(await controller(row).getLatest('s1')).toMatchObject({
      serverId: 's1',
      timestamp: 5_000,
      cpu: 12,
      mounts: [{ mount: '/' }],
      processes: [{ id: '1' }],
      containers: [],
      ports: [{ localPort: 80 }],
      history: [],
      alerts: [],
    });
  });

  it('returns nothing for a server without reports', async () => {
    expect(await controller(null).getLatest('s1')).toBeNull();
    expect(await controller(null).getPorts('s1')).toEqual([]);
  });
});
