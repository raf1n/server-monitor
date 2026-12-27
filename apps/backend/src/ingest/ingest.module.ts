import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AlertsModule } from '../alerts/alerts.module';
import { ApiKeysModule } from '../api-keys/api-keys.module';
import { AvailabilityModule } from '../availability/availability.module';
import { MetricSnapshotEntity } from '../database/entities/metric-snapshot.entity';
import { LogsModule } from '../logs/logs.module';
import { WebsocketModule } from '../websocket/websocket.module';
import { IngestController } from './ingest.controller';
import { IngestQuotaService } from './ingest-quota.service';
import { ReportsService } from './reports.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([MetricSnapshotEntity]),
    AlertsModule,
    ApiKeysModule,
    AvailabilityModule,
    LogsModule,
    WebsocketModule,
  ],
  controllers: [IngestController],
  providers: [IngestQuotaService, ReportsService],
})
export class IngestModule {}
