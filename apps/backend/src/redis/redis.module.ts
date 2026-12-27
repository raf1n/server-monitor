import { Global, Inject, Logger, Module, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

export const REDIS_CLIENT = 'REDIS_CLIENT';

const logger = new Logger('Redis');

@Global()
@Module({
  providers: [
    {
      provide: REDIS_CLIENT,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const client = new Redis({
          host: config.get('REDIS_HOST', 'localhost'),
          port: config.get('REDIS_PORT', 6379),
          password: config.get('REDIS_PASSWORD') || undefined,
          maxRetriesPerRequest: null,
        });
        client.on('error', (err) => logger.error(`Connection error: ${err.message}`));
        client.on('reconnecting', () => logger.warn('Reconnecting...'));
        return client;
      },
    },
  ],
  exports: [REDIS_CLIENT],
})
export class RedisModule implements OnModuleInit, OnModuleDestroy {
  constructor(@Inject(REDIS_CLIENT) private readonly redis: Redis) {}

  onModuleInit() {
    this.removeOldQueue().catch((err: Error) => {
      logger.warn(`Could not remove the old queue: ${err.message}`);
    });
  }

  async onModuleDestroy() {
    await this.redis.quit().catch(() => undefined);
  }

  /** Versions before 2027 kept reports in a queue, which nothing empties any more. */
  private async removeOldQueue(): Promise<void> {
    for await (const keys of this.redis.scanStream({
      match: 'bull:metrics-ingest:*',
      count: 500,
    })) {
      if (keys.length > 0) await this.redis.unlink(keys);
    }
  }
}
