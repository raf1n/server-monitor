import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createTransport } from 'nodemailer';
import { NotificationEntity } from '../database/entities/notification.entity';

export type OutgoingNotification = Pick<
  NotificationEntity,
  'type' | 'title' | 'message' | 'severity' | 'serverId' | 'createdAt'
> &
  Partial<Pick<NotificationEntity, 'destination' | 'meta'>>;

const TIMEOUT_MS = 10_000;

@Injectable()
export class NotificationDeliveryService {
  constructor(private readonly configService: ConfigService) {}

  async send(notification: OutgoingNotification, telegramBotToken?: string): Promise<void> {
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
        await this.sendTelegram(notification, telegramBotToken);
        return;
      default:
        throw new Error(`Unknown notification type: ${notification.type}`);
    }
  }

  private async sendEmail(notification: OutgoingNotification): Promise<void> {
    const env = (key: string) => this.configService.get<string>(key) || undefined;
    const host = env('SMTP_HOST');
    if (!host) throw new Error('Email is not configured: set SMTP_HOST on the server');
    if (!notification.destination) throw new Error('No email address configured');

    const port = Number(env('SMTP_PORT') ?? 587);
    const user = env('SMTP_USER');
    const transport = createTransport({
      host,
      port,
      secure: port === 465,
      auth: user ? { user, pass: env('SMTP_PASSWORD') } : undefined,
      connectionTimeout: TIMEOUT_MS,
      greetingTimeout: TIMEOUT_MS,
      socketTimeout: TIMEOUT_MS,
    });
    await transport.sendMail({
      from: env('SMTP_FROM') ?? user ?? notification.destination,
      to: notification.destination,
      subject: `[${notification.severity.toUpperCase()}] ${notification.title}`,
      text: notification.message,
    });
  }

  private async sendWebhook(notification: OutgoingNotification): Promise<void> {
    const url = notification.destination;
    if (!url) {
      throw new Error('No webhook URL configured');
    }

    const response = await fetch(url, {
      method: 'POST',
      signal: AbortSignal.timeout(TIMEOUT_MS),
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

  private async sendDiscord(notification: OutgoingNotification): Promise<void> {
    const url = notification.destination;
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
      signal: AbortSignal.timeout(TIMEOUT_MS),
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

  private async sendTelegram(
    notification: OutgoingNotification,
    botToken?: string,
  ): Promise<void> {
    const chatId = notification.destination;
    if (!botToken || !chatId) {
      throw new Error('Telegram not configured');
    }

    const text = `${notification.title}\n${notification.message}\nSeverity: ${notification.severity}`;
    const response = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
      }),
    });

    if (!response.ok) {
      throw new Error(`Telegram API returned ${response.status}`);
    }
  }
}
