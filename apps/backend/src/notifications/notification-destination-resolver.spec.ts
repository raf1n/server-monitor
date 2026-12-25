import { NotificationDestinationResolver } from './notification-destination-resolver';

const resolver = (saved: Record<string, string>, env: Record<string, string> = {}) =>
  new NotificationDestinationResolver(
    { getWithFallback: async (k: string) => saved[k] ?? null } as never,
    { get: (k: string) => env[k] } as never,
  );

describe('NotificationDestinationResolver', () => {
  it('returns the Telegram bot token saved in settings', async () => {
    const saved = { 'notification.telegram.bot_token': 't', 'notification.telegram.chat_id': '42' };
    expect(await resolver(saved).resolve()).toEqual([
      { type: 'telegram', destination: '42', telegramBotToken: 't' },
    ]);
  });

  it('prefers saved addresses over the environment', async () => {
    const found = await resolver({ 'notification.email': 'a@x' }, { NOTIFICATION_EMAIL: 'b@x' })
      .resolve();
    expect(found).toEqual([{ type: 'email', destination: 'a@x' }]);
  });
});
