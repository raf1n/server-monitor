import { Body, Controller, Get, HttpCode, Post, Param, Query, ParseUUIDPipe, UseGuards } from '@nestjs/common';
import { NotificationsService } from './notifications.service';
import { ListNotificationsQuery, TestNotificationDto } from '../dtos/notifications.dto';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';

@Controller('notifications')
@Roles('admin')
@UseGuards(RolesGuard)
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  async findAll(@Query() query: ListNotificationsQuery) {
    return this.notifications.findAll({
      serverId: query.serverId,
      status: query.status,
      limit: query.limit ? parseInt(query.limit, 10) : 50,
      offset: query.offset ? parseInt(query.offset, 10) : 0,
    });
  }

  @Post('test')
  @HttpCode(200)
  async sendTest(@Body() body: TestNotificationDto) {
    return this.notifications.sendTest(body);
  }

  @Get(':id')
  async findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.notifications.findOne(id);
  }
}
