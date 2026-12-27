import { HttpException } from '@nestjs/common';
import { IngestQuotaService } from './ingest-quota.service';

const MB = 1024 * 1024;

function setup(maxMb?: number) {
  const used = new Map<string, number>();
  const redis = {
    multi: () => {
      let key = '';
      let bytes = 0;
      const chain = {
        set: () => chain,
        incrby: (k: string, n: number) => {
          key = k;
          bytes = n;
          return chain;
        },
        exec: async () => {
          used.set(key, (used.get(key) ?? 0) + bytes);
          return [
            [null, 'OK'],
            [null, used.get(key)],
          ];
        },
      };
      return chain;
    },
  };
  return new IngestQuotaService(
    redis as never,
    { get: (_: string, fallback: number) => maxMb ?? fallback } as never,
  );
}

describe('IngestQuotaService', () => {
  it('refuses a key that sent more than its hourly amount', async () => {
    const quota = setup(2);
    await quota.use('key-a', 'srv-a', MB);
    await quota.use('key-a', 'srv-a', MB);
    const error = await quota.use('key-a', 'srv-a', 1).catch((e: HttpException) => e);
    expect((error as HttpException).getStatus()).toBe(429);
  });

  it('counts keys, and servers that share a key, separately', async () => {
    const quota = setup(1);
    await quota.use('key-a', 'srv-a', MB);
    await expect(quota.use('key-b', 'srv-a', MB)).resolves.toBeUndefined();
    await expect(quota.use('key-a', 'srv-b', MB)).resolves.toBeUndefined();
  });

  it('leaves room for a busy server reporting every 10 seconds', async () => {
    const quota = setup();
    for (let i = 0; i < 360; i++) await quota.use('key-a', 'srv-a', 200 * 1024);
  });
});
