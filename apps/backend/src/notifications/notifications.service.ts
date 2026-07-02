import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { LessThan, Repository } from 'typeorm';
import { NotificationEntity } from '../database/entities/notification.entity';
import { NotificationDestinationResolver } from './notification-destination-resolver';
import { NotificationDeliveryService } from './notification-delivery.service';

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    @InjectRepository(NotificationEntity)
    private readonly notificationRepo: Repository<NotificationEntity>,
    private readonly destinationResolver: NotificationDestinationResolver,
    private readonly deliveryService: NotificationDeliveryService,
  ) {}

  async findAll(params: {
    serverId?: string;
    status?: string;
    limit?: number;
    offset?: number;
  }): Promise<NotificationEntity[]> {
    const where: Record<string, unknown> = {};
    if (params.serverId) where.serverId = params.serverId;
    if (params.status) where.status = params.status;

    return this.notificationRepo.find({
      where,
      order: { createdAt: 'DESC' },
      take: Math.min(params.limit || 50, 500),
      skip: params.offset || 0,
    });
  }

  async findOne(id: string): Promise<NotificationEntity | null> {
    try {
      const notification = await this.notificationRepo.findOneBy({ id });
      return notification || null;
    } catch {
      return null;
    }
  }

  async create(data: {
    serverId?: string;
    type: string;
    title: string;
    message: string;
    severity: string;
    destination?: string;
    meta?: Record<string, unknown>;
  }): Promise<NotificationEntity> {
    const notification = this.notificationRepo.create(data);
    return this.notificationRepo.save(notification);
  }

  async dispatchFromAlert(alert: {
    id: string;
    serverId?: string;
    title: string;
    message: string;
    severity: string;
  }): Promise<void> {
    const destinations = await this.destinationResolver.resolve(alert.serverId);

    for (const dest of destinations) {
      try {
        const notification = await this.create({
          serverId: alert.serverId,
          type: dest.type,
          title: alert.title,
          message: alert.message,
          severity: alert.severity,
          destination: dest.destination,
          meta: { alertId: alert.id },
        });

        await this.send(notification);
      } catch (err) {
        this.logger.error(
          `Failed to dispatch ${dest.type} notification: ${(err as Error).message}`,
        );
      }
    }
  }

  async send(notification: NotificationEntity): Promise<void> {
    try {
      await this.deliveryService.send(notification);
      await this.markSent(notification.id);
    } catch (err) {
      await this.markFailed(notification.id, (err as Error).message);
    }
  }

  private async markSent(id: string): Promise<void> {
    await this.notificationRepo.update(id, { status: 'sent' });
  }

  private async markFailed(id: string, error: string): Promise<void> {
    await this.notificationRepo.update(id, {
      status: 'failed',
      meta: { error },
    });
  }

  async deleteOld(before: Date): Promise<number> {
    const result = await this.notificationRepo.delete({ createdAt: LessThan(before) });
    return result.affected || 0;
  }
}
