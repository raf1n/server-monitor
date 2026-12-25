import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { AddSiteCheckDto } from '../dtos/site-checks.dto';
import { SiteChecksService } from './site-checks.service';

@Controller('site-checks')
@UseGuards(RolesGuard)
export class SiteChecksController {
  constructor(private readonly sites: SiteChecksService) {}

  @Get()
  list() {
    return this.sites.list();
  }

  // Admins only: this backend opens the address, which may be on its internal network.
  @Post()
  @Roles('admin')
  add(@Body() body: AddSiteCheckDto) {
    return this.sites.add(body.url);
  }

  @Delete(':id')
  @Roles('admin')
  @HttpCode(204)
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    await this.sites.remove(id);
  }
}
