import {
  Controller,
  Post,
  Body,
  Headers,
  HttpCode,
  HttpStatus,
  UnauthorizedException,
  BadRequestException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Throttle } from '@nestjs/throttler';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { validateOrReject } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { timingSafeEqual } from 'crypto';
import { Public } from '../auth/public.decorator';
import { INGEST_QUEUE } from '../workers/workers.module';
import { ApiKeysService } from '../api-keys/api-keys.service';
import { IngestDataDto } from '../dtos/ingest.dto';
import { IngestQuotaService } from './ingest-quota.service';
import { buildMetricsIngestJob, MetricsIngestJob } from './ingest.types';

@Public()
@Throttle({ default: { limit: 300, ttl: 60_000 } })
@Controller('ingest')
export class IngestController {
  constructor(
    @InjectQueue(INGEST_QUEUE)
    private readonly ingestQueue: Queue<MetricsIngestJob>,
    private readonly apiKeys: ApiKeysService,
    private readonly quota: IngestQuotaService,
    private readonly configService: ConfigService,
  ) {}

  @Post()
  @HttpCode(HttpStatus.ACCEPTED)
  async ingest(@Body() rawBody: Record<string, unknown>, @Headers('x-api-key') apiKey: string) {
    if (!apiKey) {
      throw new UnauthorizedException('Missing x-api-key header');
    }

    // Validate scalar fields here. Lists are taken from the raw body when the job is built.
    const dto = plainToInstance(IngestDataDto, rawBody);
    try {
      await validateOrReject(dto);
    } catch (errors) {
      throw new BadRequestException('Invalid ingest payload');
    }

    if (!dto.serverId) {
      throw new BadRequestException('serverId is required');
    }

    // Check master key first (env var)
    const masterKey = this.configService.get<string>('AGENT_API_KEY');
    if (
      masterKey &&
      apiKey.length === masterKey.length &&
      timingSafeEqual(Buffer.from(apiKey), Buffer.from(masterKey))
    ) {
      await this.addMetricsJob('master', dto, rawBody);
      return { accepted: true };
    }

    // Check per-server API keys in database
    const result = await this.apiKeys.validate(apiKey);
    if (result) {
      // Only keys made before the server ID was required can lack one.
      if (result.serverId && dto.serverId !== result.serverId) {
        throw new UnauthorizedException('API key is not authorized for this server');
      }
      await this.addMetricsJob(result.id, dto, rawBody);
      return { accepted: true };
    }

    throw new UnauthorizedException('Invalid API key');
  }

  private async addMetricsJob(
    keyId: string,
    dto: { serverId: string } & Partial<Omit<MetricsIngestJob, 'serverId'>>,
    rawBody: Record<string, unknown>,
  ): Promise<void> {
    const job = buildMetricsIngestJob(dto, rawBody);
    await this.quota.use(keyId, job.serverId, Buffer.byteLength(JSON.stringify(job)));
    await this.ingestQueue.add('metrics', job, {
      jobId: `${job.serverId}|${job.timestamp}`,
      removeOnComplete: { age: 3600 },
    });
  }
}
