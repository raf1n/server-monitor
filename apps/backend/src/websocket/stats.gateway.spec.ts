import * as jwt from 'jsonwebtoken';
import { StatsGateway } from './stats.gateway';

const config: Record<string, string> = {
  JWT_SECRET: 'test-secret-test-secret-test-secret',
  CORS_ORIGIN: 'https://pc.example.ts.net',
};
const user = { userId: '1', username: 'admin', role: 'admin', sessionId: 's1' };

function connect({
  origin = config.CORS_ORIGIN,
  sessionOpen = true,
  secret = config.JWT_SECRET,
} = {}) {
  const token = jwt.sign({ sub: '1', jti: 's1' }, secret);
  const get = (key: string) => config[key];
  const gateway = new StatsGateway(
    {} as never,
    { get, getOrThrow: get } as never,
    { find: async () => (sessionOpen ? user : null) } as never,
  );
  const client = {
    data: {} as { user?: typeof user },
    join: jest.fn(),
    handshake: { headers: { origin, host: 'pc.example.ts.net', cookie: `token=${token}` } },
  };
  return { client, result: gateway.authorize(client as never) };
}

describe('StatsGateway', () => {
  it('accepts a logged-in dashboard', async () => {
    const { client, result } = connect();
    await result;
    expect(client.data.user?.role).toBe('admin');
    expect(client.join).toHaveBeenCalledWith(['session:s1', 'user:1']);
  });

  it.each([
    ['another site, even with a valid login cookie', { origin: 'https://pc.example.ts.net:8443' }],
    ['a session that has ended', { sessionOpen: false }],
    ['a token signed with another secret', { secret: 'x' }],
  ])('refuses %s', async (_name, options) => {
    const { client, result } = connect(options);
    await expect(result).rejects.toThrow();
    expect(client.data.user).toBeUndefined();
  });
});
