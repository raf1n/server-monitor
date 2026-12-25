import { Module } from '@nestjs/common';
import { AlertsModule } from '../alerts/alerts.module';
import { AvailabilityService } from './availability.service';

@Module({
  imports: [AlertsModule],
  providers: [AvailabilityService],
  exports: [AvailabilityService],
})
export class AvailabilityModule {}
