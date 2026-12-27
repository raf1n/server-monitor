import type { LogReplyDto } from '../dtos/logs.dto';
import { LogsService } from '../logs/logs.service';
import { IngestController } from './ingest.controller';

const app = { source: 'pm2' as const, id: 'pm2-shop-0' };
const lines = [{ stream: 'out' as const, text: 'hello' }];
const KEYS: Record<string, { id: string; serverId?: string }> = {
  own: { id: '1', serverId: 'srv-a' },
  shared: { id: '2' },
};

function setup() {
  const logs = new LogsService();
  const controller = new IngestController(
    { handle: jest.fn() } as never,
    { validate: async (key: string) => KEYS[key] ?? null } as never,
    { use: jest.fn() } as never,
    logs,
    { get: () => 'master-key' } as never,
  );
  const send = (key: string, serverId: string) =>
    controller.receiveLog({ ...app, serverId, status: 'ok', lines } as LogReplyDto, key);
  return { logs, controller, send };
}

describe('IngestController logs', () => {
  it('tells an agent which log is wanted, and passes it on', async () => {
    const { logs, controller, send } = setup();
    expect(await controller.ingest({ serverId: 'srv-a' }, 'own')).toMatchObject({ logs: [] });
    logs.view('srv-a', app);
    expect(await controller.ingest({ serverId: 'srv-a' }, 'own')).toMatchObject({ logs: [app] });
    await send('own', 'srv-a');
    expect(logs.view('srv-a', app).reply).toEqual({ ...app, status: 'ok', lines });
  });

  it.each(['shared', 'master-key'])('takes no logs with the key "%s"', async (key) => {
    const { logs, controller, send } = setup();
    logs.view('srv-a', app);
    expect(await controller.ingest({ serverId: 'srv-a' }, key)).toEqual({ accepted: true });
    expect(logs.view('srv-a', app).reply?.status).toBe('shared_key');
    await expect(send(key, 'srv-a')).rejects.toThrow('made for this server');
  });

  it("refuses another server's key, and unknown or missing ones", async () => {
    const { logs, send } = setup();
    logs.view('srv-b', app);
    await expect(send('own', 'srv-b')).rejects.toThrow('not authorized');
    await expect(send('nonsense', 'srv-b')).rejects.toThrow('Invalid API key');
    await expect(send('', 'srv-b')).rejects.toThrow('Missing');
    // Same number of characters as the master key, but more bytes.
    await expect(send('mäster-key', 'srv-b')).rejects.toThrow('Invalid API key');
    expect(logs.view('srv-b', app).reply).toBeNull();
  });
});
