import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { NotificationEntity } from '../database/entities/notification.entity';
import { NotificationsService } from './notifications.service';
import { NotificationsController } from './notifications.controller';
import { SettingsModule } from '../settings/settings.module';
import { NotificationDestinationResolver } from './notification-destination-resolver';
import { NotificationDeliveryService } from './notification-delivery.service';

@Module({
  imports: [TypeOrmModule.forFeature([NotificationEntity]), SettingsModule],
  providers: [
    NotificationsService,
    NotificationDestinationResolver,
    NotificationDeliveryService,
  ],
  controllers: [NotificationsController],
  exports: [NotificationsService],
})
export class NotificationsModule {}
