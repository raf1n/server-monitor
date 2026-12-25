import { Controller, Get, Param, Query, Logger, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ServersService } from './servers.service';
import { MetricSnapshotEntity } from '../database/entities/metric-snapshot.entity';
import { ListMetricsQuery, METRIC_RANGES } from '../dtos/servers.dto';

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

  @Get(':serverId/ports')
  async getPorts(@Param('serverId') serverId: string) {
    if (!this.metricRepo) return [];
    try {
      const snapshot = await this.metricRepo.findOne({
        where: { serverId },
        order: { timestamp: 'DESC' },
      });
      return snapshot?.ports || [];
    } catch (err) {
      this.logger.error(`Failed to fetch ports for ${serverId}: ${(err as Error).message}`);
      return [];
    }
  }

  @Get(':serverId/containers')
  async getContainers(@Param('serverId') serverId: string) {
    if (!this.metricRepo) return [];
    try {
      const snapshot = await this.metricRepo.findOne({
        where: { serverId },
        order: { timestamp: 'DESC' },
      });
      return snapshot?.containers || [];
    } catch (err) {
      this.logger.error(`Failed to fetch containers for ${serverId}: ${(err as Error).message}`);
      return [];
    }
  }

  @Get(':serverId/processes')
  async getProcesses(@Param('serverId') serverId: string) {
    if (!this.metricRepo) return [];
    try {
      const snapshot = await this.metricRepo.findOne({
        where: { serverId },
        order: { timestamp: 'DESC' },
      });
      return snapshot?.processes || [];
    } catch (err) {
      this.logger.error(`Failed to fetch processes for ${serverId}: ${(err as Error).message}`);
      return [];
    }
  }

  @Get(':serverId/metrics/latest')
  async getLatest(@Param('serverId') serverId: string) {
    if (!this.metricRepo) return null;
    try {
      const snapshot = await this.metricRepo.findOne({
        where: { serverId },
        order: { timestamp: 'DESC' },
      });
      if (!snapshot) return null;
      return snapshot.raw;
    } catch {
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
