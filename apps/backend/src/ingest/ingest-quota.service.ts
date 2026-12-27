import { HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type Redis from 'ioredis';
import { REDIS_PUBLISHER } from '../redis/redis.module';

const HOUR_SECONDS = 3600;

/** Limits how much one server can store, so that a hacked one cannot fill the disk. */
@Injectable()
export class IngestQuotaService {
  private readonly maxMb: number;

  constructor(
    @Inject(REDIS_PUBLISHER) private readonly redis: Redis,
    config: ConfigService,
  ) {
    this.maxMb = Number(config.get('INGEST_MAX_MB_PER_HOUR', 100));
  }

  /** Counts a report, and throws when the key sent too much for this server within the hour. */
  async use(keyId: string, serverId: string, bytes: number): Promise<void> {
    const key = `ingest:bytes:${keyId}:${serverId}`;
    const replies = await this.redis
      .multi()
      .set(key, 0, 'EX', HOUR_SECONDS, 'NX')
      .incrby(key, bytes)
      .exec();
    if (Number(replies?.[1]?.[1]) > this.maxMb * 1024 * 1024) {
      throw new HttpException(
        `This server sent more than ${this.maxMb} MB within an hour (INGEST_MAX_MB_PER_HOUR)`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }
}
