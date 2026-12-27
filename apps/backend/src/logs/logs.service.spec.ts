import type { LogReply, LogRequest } from '@server-monitor/shared';
import { LogsService } from './logs.service';

const app: LogRequest = { source: 'pm2', id: 'pm2-shop-0' };
const reply: LogReply = { ...app, status: 'ok', lines: [{ stream: 'out', text: 'hello' }] };

describe('LogsService', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('asks only the right server, and hands over its answer', () => {
    const logs = new LogsService();
    expect(logs.view('a', app)).toEqual({ reply: null, isNew: true });
    expect(logs.wanted('a')).toEqual([app]);
    expect(logs.wanted('b')).toEqual([]);

    logs.answer('a', reply);
    expect(logs.view('a', app)).toEqual({ reply, isNew: false });
  });

  it('drops logs that nobody asked for', () => {
    const logs = new LogsService();
    logs.answer('a', reply);
    logs.view('b', app);
    logs.answer('a', reply);
    expect(logs.view('b', app).reply).toBeNull();
    expect(logs.view('a', app).reply).toBeNull();
  });

  it('forgets a log soon after the viewer is closed', () => {
    const logs = new LogsService();
    logs.view('a', app);
    logs.answer('a', reply);
    jest.advanceTimersByTime(31_000);
    expect((logs as unknown as { viewings: Map<string, unknown> }).viewings.size).toBe(0);
    expect(logs.view('a', app).reply).toBeNull();
  });

  it('limits how many logs an agent has to read', () => {
    const logs = new LogsService();
    for (let i = 0; i < 9; i++) logs.view('a', { source: 'docker', id: String(i) });
    expect(logs.wanted('a').map(({ id }) => id)).toEqual(['4', '5', '6', '7', '8']);
  });
});
