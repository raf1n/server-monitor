import { IsIn, IsOptional } from 'class-validator';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** Chart ranges, and the width of the time bucket that each chart point averages. */
export const METRIC_RANGES = {
  '5m': { rangeMs: 5 * MINUTE, bucketMs: 5_000 },
  '15m': { rangeMs: 15 * MINUTE, bucketMs: 15_000 },
  '1h': { rangeMs: HOUR, bucketMs: MINUTE },
  '24h': { rangeMs: 24 * HOUR, bucketMs: 15 * MINUTE },
  '7d': { rangeMs: 7 * 24 * HOUR, bucketMs: 2 * HOUR },
};

export class ListMetricsQuery {
  @IsOptional()
  @IsIn(Object.keys(METRIC_RANGES))
  range?: keyof typeof METRIC_RANGES;
}
