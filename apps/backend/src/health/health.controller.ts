import { Controller, Get, Logger, ServiceUnavailableException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Inject } from '@nestjs/common';
import { REDIS_PUBLISHER } from '../redis/redis.module';
import { Public } from '../auth/public.decorator';
import type Redis from 'ioredis';
import { MetricSnapshotEntity } from '../database/entities/metric-snapshot.entity';
import * as buildInfo from '../../build-info.json';

@Public()
@Controller('health')
export class HealthController {
  private readonly logger = new Logger(HealthController.name);

  constructor(
    @InjectRepository(MetricSnapshotEntity)
    private readonly metricRepo?: Repository<MetricSnapshotEntity>,
    @Inject(REDIS_PUBLISHER) private readonly redis?: Redis,
  ) {}

  @Get('version')
  version() {
    return buildInfo;
  }

  @Get()
  async check() {
    const status: Record<string, string> = {};

    // DB check
    if (this.metricRepo) {
      try {
        await Promise.race([
          this.metricRepo.findOne({
            where: {},
            order: { timestamp: 'DESC' },
          }),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('DB query timed out')), 2000),
          ),
        ]);
        status.database = 'ok';
      } catch {
        status.database = 'error';
      }
    } else {
      status.database = 'not_configured';
    }

    if (this.redis) {
      try {
        await Promise.race([
          this.redis.ping(),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('Redis ping timed out')), 2000),
          ),
        ]);
        status.redis = 'ok';
      } catch {
        status.redis = 'error';
      }
    } else {
      status.redis = 'not_configured';
    }

    const healthy = Object.values(status).every((s) => s === 'ok');
    const body = { status: healthy ? 'ok' : 'degraded', checks: status };

    if (!healthy) {
      throw new ServiceUnavailableException(body);
    }
    return body;
  }
}
