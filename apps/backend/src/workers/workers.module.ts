import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BullModule } from '@nestjs/bullmq';
import { MetricsProcessor } from './metrics.processor';
import { MetricSnapshotEntity } from '../database/entities/metric-snapshot.entity';
import { AvailabilityModule } from '../availability/availability.module';
import { AlertsModule } from '../alerts/alerts.module';
import { NotificationsModule } from '../notifications/notifications.module';

export const INGEST_QUEUE = 'metrics-ingest';

@Module({
  imports: [
    BullModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        connection: {
          host: config.get<string>('REDIS_HOST', 'localhost'),
          port: Number(config.get<string>('REDIS_PORT', '6379')) || 6379,
          password: config.get<string>('REDIS_PASSWORD') || undefined,
          maxRetriesPerRequest: null,
        },
        defaultJobOptions: {
          removeOnComplete: { age: 3600 },
          removeOnFail: { age: 86400 * 7 },
          attempts: 3,
          backoff: { type: 'exponential', delay: 2000 },
          timeout: 30000,
        },
      }),
    }),
    BullModule.registerQueue({ name: INGEST_QUEUE }),
    TypeOrmModule.forFeature([MetricSnapshotEntity]),
    AlertsModule,
    AvailabilityModule,
    NotificationsModule,
  ],
  providers: [MetricsProcessor],
})
export class WorkersModule {}
