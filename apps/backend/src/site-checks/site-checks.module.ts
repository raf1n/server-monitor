import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AlertsModule } from '../alerts/alerts.module';
import { SiteCheckEntity } from '../database/entities/site-check.entity';
import { SiteChecksController } from './site-checks.controller';
import { SiteChecksService } from './site-checks.service';

@Module({
  imports: [TypeOrmModule.forFeature([SiteCheckEntity]), AlertsModule],
  controllers: [SiteChecksController],
  providers: [SiteChecksService],
})
export class SiteChecksModule {}
