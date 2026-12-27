import { Body, Controller, HttpCode, Logger, Param, Post, Req, UseGuards } from '@nestjs/common';
import type { LogReply } from '@server-monitor/shared';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { LogRequestDto } from '../dtos/logs.dto';
import { LogsService } from './logs.service';

@Controller('servers/:serverId/logs')
@Roles('admin')
@UseGuards(RolesGuard)
export class LogsController {
  private readonly logger = new Logger(LogsController.name);

  constructor(private readonly logs: LogsService) {}

  // Not a GET: it makes the agent read a log, and only other methods check who is asking.
  @Post()
  @HttpCode(200)
  view(
    @Param('serverId') serverId: string,
    @Body() body: LogRequestDto,
    @Req() req: { user: { username: string } },
  ): { reply: LogReply | null } {
    const { reply, isNew } = this.logs.view(serverId, body);
    if (isNew) {
      this.logger.log(
        `${req.user.username} opened a log: ${JSON.stringify([serverId, body.source, body.id])}`,
      );
    }
    return { reply };
  }
}
