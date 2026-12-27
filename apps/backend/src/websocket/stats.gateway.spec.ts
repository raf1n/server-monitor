import * as jwt from 'jsonwebtoken';
import { StatsGateway } from './stats.gateway';

const config: Record<string, string> = {
  JWT_SECRET: 'test-secret-test-secret-test-secret',
  CORS_ORIGIN: 'https://pc.example.ts.net',
};
const token = jwt.sign({ sub: '1', username: 'admin', role: 'admin' }, config.JWT_SECRET);

function connect(origin: string) {
  const gateway = new StatsGateway({} as never, { get: (key: string) => config[key] } as never);
  const client = {
    id: 'c1',
    data: {} as { user?: { role: string } },
    disconnect: jest.fn(),
    handshake: { headers: { origin, host: 'pc.example.ts.net', cookie: `token=${token}` } },
  };
  gateway.handleConnection(client as never);
  return client;
}

describe('StatsGateway', () => {
  it('accepts a logged-in dashboard', () => {
    const client = connect('https://pc.example.ts.net');
    expect(client.disconnect).not.toHaveBeenCalled();
    expect(client.data.user?.role).toBe('admin');
  });

  it('refuses another site, even with a valid login cookie', () => {
    const client = connect('https://pc.example.ts.net:8443');
    expect(client.disconnect).toHaveBeenCalled();
    expect(client.data.user).toBeUndefined();
  });
});
