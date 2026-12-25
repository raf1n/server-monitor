import * as nodemailer from 'nodemailer';
import { NotificationDeliveryService, OutgoingNotification } from './notification-delivery.service';

jest.mock('nodemailer', () => ({ createTransport: jest.fn() }));

const base: OutgoingNotification = {
  type: 'email',
  title: 'web_1 is down',
  message: 'web_1 stopped reporting.',
  severity: 'critical',
  serverId: 's1',
  createdAt: new Date('2026-12-25T00:00:00Z'),
};

function setup(env: Record<string, string>) {
  const sendMail = jest.fn(async () => undefined);
  const createTransport = nodemailer.createTransport as jest.Mock;
  createTransport.mockReset().mockReturnValue({ sendMail });
  const fetchMock = jest.fn<Promise<{ ok: boolean }>, [string, RequestInit]>(async () => ({ ok: true }));
  global.fetch = fetchMock as never;
  const service = new NotificationDeliveryService({ get: (k: string) => env[k] } as never);
  return { service, sendMail, createTransport, fetchMock };
}

describe('NotificationDeliveryService', () => {
  it('sends email over the configured SMTP server', async () => {
    const t = setup({
      SMTP_HOST: 'smtp.example.com',
      SMTP_USER: 'u',
      SMTP_PASSWORD: 'p',
      SMTP_FROM: 'monitor@example.com',
    });
    await t.service.send({ ...base, destination: 'ops@example.com' });
    expect(t.createTransport).toHaveBeenCalledWith(
      expect.objectContaining({
        host: 'smtp.example.com',
        port: 587,
        secure: false,
        auth: { user: 'u', pass: 'p' },
      }),
    );
    expect(t.sendMail).toHaveBeenCalledWith({
      from: 'monitor@example.com',
      to: 'ops@example.com',
      subject: '[CRITICAL] web_1 is down',
      text: 'web_1 stopped reporting.',
    });
  });

  it('fails, instead of pretending, when SMTP is not configured', async () => {
    const t = setup({});
    await expect(t.service.send({ ...base, destination: 'ops@example.com' })).rejects.toThrow(
      'SMTP_HOST',
    );
  });

  it('uses the bot token from settings and sends plain text to Telegram', async () => {
    const t = setup({ TELEGRAM_BOT_TOKEN: 'env-token' });
    await t.service.send({ ...base, type: 'telegram', destination: '42' }, 'saved-token');
    const [url, init] = t.fetchMock.mock.calls[0];
    expect(url).toBe('https://api.telegram.org/botsaved-token/sendMessage');
    // Markdown mode rejects messages with an unpaired "_", as in "web_1".
    expect(JSON.parse(init.body as string)).toEqual({
      chat_id: '42',
      text: 'web_1 is down\nweb_1 stopped reporting.\nSeverity: critical',
    });
  });
});
