import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SettingsService } from '../settings/settings.service';

@Injectable()
export class NotificationDestinationResolver {
  constructor(
    private readonly settingsService: SettingsService,
    private readonly configService: ConfigService,
  ) {}

  async resolve(serverId?: string): Promise<Array<{ type: string; destination?: string }>> {
    const destinations: Array<{ type: string; destination?: string }> = [];

    const read = async (key: string): Promise<string | null> => {
      return this.settingsService.getWithFallback(key, serverId);
    };

    const email = await read('notification.email');
    if (email) {
      destinations.push({ type: 'email', destination: email });
    } else if (this.configService.get<string>('NOTIFICATION_EMAIL')) {
      destinations.push({
        type: 'email',
        destination: this.configService.get<string>('NOTIFICATION_EMAIL') || undefined,
      });
    }

    const webhook = await read('notification.webhook');
    if (webhook) {
      destinations.push({ type: 'webhook', destination: webhook });
    } else if (this.configService.get<string>('WEBHOOK_URL')) {
      destinations.push({
        type: 'webhook',
        destination: this.configService.get<string>('WEBHOOK_URL') || undefined,
      });
    }

    const discord = await read('notification.discord');
    if (discord) {
      destinations.push({ type: 'discord', destination: discord });
    } else if (this.configService.get<string>('NOTIFICATION_DISCORD_WEBHOOK')) {
      destinations.push({
        type: 'discord',
        destination: this.configService.get<string>('NOTIFICATION_DISCORD_WEBHOOK') || undefined,
      });
    }

    const telegramBot = await read('notification.telegram.bot_token');
    const telegramChat = await read('notification.telegram.chat_id');
    if (telegramBot && telegramChat) {
      destinations.push({ type: 'telegram', destination: telegramChat });
    } else if (
      this.configService.get<string>('TELEGRAM_BOT_TOKEN') &&
      this.configService.get<string>('TELEGRAM_CHAT_ID')
    ) {
      destinations.push({
        type: 'telegram',
        destination: this.configService.get<string>('TELEGRAM_CHAT_ID') || undefined,
      });
    }

    return destinations;
  }
}
