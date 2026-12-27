import { SessionsService } from './sessions.service';

function setup() {
  const sets = new Map<string, Set<string>>();
  const redis = {
    sadd: (key: string, id: string) => sets.set(key, (sets.get(key) ?? new Set()).add(id)),
    sismember: async (key: string, id: string) => (sets.get(key)?.has(id) ? 1 : 0),
    srem: async (key: string, id: string) => sets.get(key)?.delete(id),
    del: async (key: string) => sets.delete(key),
    multi: () => {
      const chain = {
        sadd: (key: string, id: string) => (redis.sadd(key, id), chain),
        expire: () => chain,
        exec: async () => [],
      };
      return chain;
    },
  };
  const users = {
    findOne: jest.fn(
      async (): Promise<object | null> => ({ id: 'u', username: 'a', role: 'admin' }),
    ),
  };
  return { sessions: new SessionsService(redis as never, users as never), users };
}

describe('SessionsService', () => {
  it('ends one session and keeps the others', async () => {
    const { sessions } = setup();
    await sessions.open('u', 'phone');
    await sessions.open('u', 'laptop');
    await sessions.end('u', 'phone');
    expect(await sessions.find({ sub: 'u', jti: 'phone' })).toBeNull();
    expect((await sessions.find({ sub: 'u', jti: 'laptop' }))?.role).toBe('admin');
  });

  it('keeps only the current session after a password change', async () => {
    const { sessions } = setup();
    await sessions.open('u', 'stolen');
    await sessions.open('u', 'mine');
    await sessions.endOthers('u', 'mine');
    expect(await sessions.find({ sub: 'u', jti: 'stolen' })).toBeNull();
    expect(await sessions.find({ sub: 'u', jti: 'mine' })).not.toBeNull();
  });

  it('refuses tokens without a session, and deleted users', async () => {
    const { sessions, users } = setup();
    expect(await sessions.find({ sub: 'u' })).toBeNull();
    await sessions.open('u', 'mine');
    users.findOne.mockResolvedValue(null);
    expect(await sessions.find({ sub: 'u', jti: 'mine' })).toBeNull();
  });
});
