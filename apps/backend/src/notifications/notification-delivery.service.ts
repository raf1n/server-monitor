import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NotificationEntity } from '../database/entities/notification.entity';

@Injectable()
export class NotificationDeliveryService {
  private readonly logger = new Logger(NotificationDeliveryService.name);

  constructor(private readonly configService: ConfigService) {}

  async send(notification: NotificationEntity): Promise<void> {
    switch (notification.type) {
      case 'email':
        await this.sendEmail(notification);
        return;
      case 'webhook':
        await this.sendWebhook(notification);
        return;
      case 'discord':
        await this.sendDiscord(notification);
        return;
      case 'telegram':
        await this.sendTelegram(notification);
        return;
      default:
        throw new Error(`Unknown notification type: ${notification.type}`);
    }
  }

  private async sendEmail(notification: NotificationEntity): Promise<void> {
    this.logger.log(
      `[EMAIL] To: ${notification.destination || 'default'}, Subject: ${notification.title}`,
    );
    this.logger.log(`[EMAIL] Body: ${notification.message}`);
  }

  private async sendWebhook(notification: NotificationEntity): Promise<void> {
    const url = notification.destination || this.configService.get<string>('WEBHOOK_DEFAULT_URL');
    if (!url) {
      throw new Error('No webhook URL configured');
    }

    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: notification.title,
        message: notification.message,
        severity: notification.severity,
        serverId: notification.serverId,
        timestamp: notification.createdAt,
        meta: notification.meta,
      }),
    });

    if (!response.ok) {
      throw new Error(`Webhook returned ${response.status}`);
    }
  }

  private async sendDiscord(notification: NotificationEntity): Promise<void> {
    const url =
      notification.destination ||
      this.configService.get<string>('NOTIFICATION_DISCORD_WEBHOOK');
    if (!url) {
      throw new Error('Discord webhook not configured');
    }

    const colors: Record<string, number> = {
      critical: 0xe74c3c,
      warning: 0xf39c12,
      info: 0x5865f2,
    };

    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'Server Monitor',
        embeds: [
          {
            title: `[${notification.severity.toUpperCase()}] ${notification.title}`,
            description: notification.message,
            color: colors[notification.severity] || 0x5865f2,
            fields: [
              {
                name: 'Server',
                value: notification.serverId || 'N/A',
                inline: true,
              },
              {
                name: 'Severity',
                value: notification.severity,
                inline: true,
              },
            ],
            timestamp: notification.createdAt.toISOString(),
          },
        ],
      }),
    });

    if (!response.ok) {
      throw new Error(`Discord webhook returned ${response.status}`);
    }
  }

  private async sendTelegram(notification: NotificationEntity): Promise<void> {
    const botToken = this.configService.get<string>('TELEGRAM_BOT_TOKEN');
    const chatId = notification.destination || this.configService.get<string>('TELEGRAM_CHAT_ID');
    if (!botToken || !chatId) {
      throw new Error('Telegram not configured');
    }

    const text = `*${notification.title}*\n${notification.message}\nSeverity: ${notification.severity}`;
    const response = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: 'Markdown',
      }),
    });

    if (!response.ok) {
      throw new Error(`Telegram API returned ${response.status}`);
    }
  }
}
