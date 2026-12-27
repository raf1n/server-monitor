import {
  Controller,
  Post,
  Body,
  Headers,
  HttpCode,
  HttpStatus,
  UnauthorizedException,
  BadRequestException,
  ForbiddenException,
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
import { LogReplyDto } from '../dtos/logs.dto';
import { LogsService } from '../logs/logs.service';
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
    private readonly logs: LogsService,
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

    const key = await this.authenticate(apiKey, dto.serverId);
    await this.addMetricsJob(key.id, dto, rawBody);

    const logs = this.logs.wanted(dto.serverId);
    if (logs.length > 0 && !key.ownsServer) {
      for (const request of logs) {
        this.logs.answer(dto.serverId, { ...request, status: 'shared_key', lines: [] });
      }
      return { accepted: true };
    }
    return { accepted: true, logs };
  }

  /** Takes a log that an admin is looking at. Answers which logs are still wanted. */
  @Post('logs')
  @HttpCode(HttpStatus.ACCEPTED)
  async receiveLog(@Body() body: LogReplyDto, @Headers('x-api-key') apiKey: string) {
    const key = await this.authenticate(apiKey, body.serverId);
    // With a key for all servers, one hacked server could show made-up logs for the others.
    if (!key.ownsServer) {
      throw new ForbiddenException('Sending logs needs an API key made for this server');
    }
    this.logs.answer(body.serverId, body);
    return { accepted: true, logs: this.logs.wanted(body.serverId) };
  }

  private async authenticate(
    apiKey: string | undefined,
    serverId: string,
  ): Promise<{ id: string; ownsServer: boolean }> {
    if (!apiKey) {
      throw new UnauthorizedException('Missing x-api-key header');
    }

    // Check master key first (env var)
    const given = Buffer.from(apiKey);
    const master = Buffer.from(this.configService.get<string>('AGENT_API_KEY') ?? '');
    if (master.length > 0 && given.length === master.length && timingSafeEqual(given, master)) {
      return { id: 'master', ownsServer: false };
    }

    // Check per-server API keys in database
    const result = await this.apiKeys.validate(apiKey);
    if (!result) throw new UnauthorizedException('Invalid API key');
    // Only keys made before the server ID was required can lack one.
    if (result.serverId && serverId !== result.serverId) {
      throw new UnauthorizedException('API key is not authorized for this server');
    }
    return { id: result.id, ownsServer: Boolean(result.serverId) };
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
