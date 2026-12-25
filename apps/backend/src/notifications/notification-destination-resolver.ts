import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SettingsService } from '../settings/settings.service';

export interface NotificationDestination {
  type: string;
  destination: string;
  telegramBotToken?: string;
}

@Injectable()
export class NotificationDestinationResolver {
  constructor(
    private readonly settingsService: SettingsService,
    private readonly configService: ConfigService,
  ) {}

  /** Configured channels. Values saved in Settings win over environment variables. */
  async resolve(serverId?: string): Promise<NotificationDestination[]> {
    const read = async (key: string, envKey: string) =>
      (await this.settingsService.getWithFallback(key, serverId)) ||
      this.configService.get<string>(envKey);

    const destinations: NotificationDestination[] = [];

    const email = await read('notification.email', 'NOTIFICATION_EMAIL');
    if (email) destinations.push({ type: 'email', destination: email });

    const webhook = await read('notification.webhook', 'WEBHOOK_URL');
    if (webhook) destinations.push({ type: 'webhook', destination: webhook });

    const discord = await read('notification.discord', 'NOTIFICATION_DISCORD_WEBHOOK');
    if (discord) destinations.push({ type: 'discord', destination: discord });

    const telegramBotToken = await read('notification.telegram.bot_token', 'TELEGRAM_BOT_TOKEN');
    const chatId = await read('notification.telegram.chat_id', 'TELEGRAM_CHAT_ID');
    if (telegramBotToken && chatId) {
      destinations.push({ type: 'telegram', destination: chatId, telegramBotToken });
    }

    return destinations;
  }
}
