import {
  Module,
  Global,
  OnModuleDestroy,
  Logger,
  Inject,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

export const REDIS_PUBLISHER = 'REDIS_PUBLISHER';
export const REDIS_SUBSCRIBER = 'REDIS_SUBSCRIBER';

function createRedisClient(label: string, config: ConfigService): Redis {
  const logger = new Logger(`Redis${label}`);
  const client = new Redis({
    host: config.get('REDIS_HOST', 'localhost'),
    port: config.get('REDIS_PORT', 6379),
    password: config.get('REDIS_PASSWORD') || undefined,
    maxRetriesPerRequest: null,
    lazyConnect: true,
  });

  client.on('error', (err) => {
    logger.error(`Connection error: ${err.message}`);
  });

  client.on('reconnecting', () => {
    logger.warn('Reconnecting...');
  });

  client.on('end', () => {
    logger.warn('Connection ended');
  });

  return client;
}

const publisherProvider = {
  provide: REDIS_PUBLISHER,
  inject: [ConfigService],
  useFactory: (config: ConfigService) => createRedisClient('Publisher', config),
};

const subscriberProvider = {
  provide: REDIS_SUBSCRIBER,
  inject: [ConfigService],
  useFactory: (config: ConfigService) => createRedisClient('Subscriber', config),
};

@Global()
@Module({
  providers: [publisherProvider, subscriberProvider],
  exports: [REDIS_PUBLISHER, REDIS_SUBSCRIBER],
})
export class RedisModule implements OnModuleDestroy {
  private readonly logger = new Logger(RedisModule.name);

  constructor(
    @Inject(REDIS_PUBLISHER) private readonly pub: Redis,
    @Inject(REDIS_SUBSCRIBER) private readonly sub: Redis,
  ) {}

  async onModuleDestroy() {
    this.logger.log('Closing Redis connections...');
    await Promise.allSettled([this.pub.quit(), this.sub.quit()]);
  }
}
