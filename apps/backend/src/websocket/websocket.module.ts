import { Module } from '@nestjs/common';
import { SessionsModule } from '../auth/sessions.module';
import { StatsGateway } from './stats.gateway';
import { WsThrottlerGuard } from './ws-throttler.guard';

@Module({
  imports: [SessionsModule],
  providers: [StatsGateway, WsThrottlerGuard],
  exports: [StatsGateway],
})
export class WebsocketModule {}
