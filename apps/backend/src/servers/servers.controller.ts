import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Logger,
  Optional,
  Param,
  Patch,
  Query,
  UseGuards,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ServersService } from './servers.service';
import { MetricSnapshotEntity } from '../database/entities/metric-snapshot.entity';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { ListMetricsQuery, METRIC_RANGES, UpdateServerDto } from '../dtos/servers.dto';

@Controller('servers')
export class ServersController {
  private readonly logger = new Logger(ServersController.name);

  constructor(
    private readonly servers: ServersService,
    @Optional()
    @InjectRepository(MetricSnapshotEntity)
    private readonly metricRepo?: Repository<MetricSnapshotEntity>,
  ) {}

  @Get()
  async findAll() {
    return this.servers.getAll();
  }

  @Patch(':serverId')
  @Roles('admin')
  @UseGuards(RolesGuard)
  async update(@Param('serverId') serverId: string, @Body() body: UpdateServerDto) {
    await this.servers.update(serverId, body);
    return { success: true };
  }

  @Delete(':serverId')
  @Roles('admin')
  @UseGuards(RolesGuard)
  @HttpCode(204)
  async remove(@Param('serverId') serverId: string) {
    await this.servers.remove(serverId);
  }

  @Get(':serverId/ports')
  async getPorts(@Param('serverId') serverId: string) {
    return (await this.findLatest(serverId))?.ports ?? [];
  }

  @Get(':serverId/containers')
  async getContainers(@Param('serverId') serverId: string) {
    return (await this.findLatest(serverId))?.containers ?? [];
  }

  @Get(':serverId/processes')
  async getProcesses(@Param('serverId') serverId: string) {
    return (await this.findLatest(serverId))?.processes ?? [];
  }

  @Get(':serverId/metrics/latest')
  async getLatest(@Param('serverId') serverId: string) {
    const latest = await this.findLatest(serverId);
    if (!latest) return null;
    return {
      ...latest,
      timestamp: latest.timestamp.getTime(),
      mounts: latest.mounts ?? [],
      processes: latest.processes ?? [],
      containers: latest.containers ?? [],
      ports: latest.ports ?? [],
      // Only sent live. Charts and alerts have their own endpoints.
      history: [],
      alerts: [],
    };
  }

  private async findLatest(serverId: string): Promise<MetricSnapshotEntity | null> {
    if (!this.metricRepo) return null;
    try {
      return await this.metricRepo.findOne({ where: { serverId }, order: { timestamp: 'DESC' } });
    } catch (err) {
      this.logger.error(`Failed to fetch latest report for ${serverId}: ${(err as Error).message}`);
      return null;
    }
  }

  @Get(':serverId/metrics')
  async getMetrics(@Param('serverId') serverId: string, @Query() query: ListMetricsQuery) {
    if (!this.metricRepo) return [];
    const { rangeMs, bucketMs } = METRIC_RANGES[query.range ?? '1h'];
    try {
      return await this.metricRepo.query(
        `SELECT (floor(extract(epoch FROM "timestamp") * 1000 / $3) * $3)::float8 AS "timestamp",
                avg(cpu) AS cpu, avg(memory) AS memory, avg(disk) AS disk,
                avg("networkIn") AS "networkIn", avg("networkOut") AS "networkOut"
           FROM metric_snapshots
          WHERE "serverId" = $1 AND "timestamp" > $2
          GROUP BY 1
          ORDER BY 1`,
        [serverId, new Date(Date.now() - rangeMs), bucketMs],
      );
    } catch (err) {
      this.logger.error(`Failed to fetch metrics for ${serverId}: ${(err as Error).message}`);
      return [];
    }
  }
}
