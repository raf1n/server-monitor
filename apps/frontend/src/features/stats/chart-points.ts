import type { MetricPoint, TimeRange } from "@/lib/types";
import { TIME_RANGES } from "@/lib/types";

/**
 * Adds a live point to the chart, at most one per bucket, and drops points that
 * left the range. Without this, live points would push the history off long charts.
 */
export function appendPoint(
  points: MetricPoint[],
  point: MetricPoint,
  range: TimeRange,
): MetricPoint[] {
  const { rangeMs, bucketMs } = TIME_RANGES[range];
  const last = points[points.length - 1];
  if (last && point.timestamp - last.timestamp < bucketMs) return points;
  return [...points.filter((p) => point.timestamp - p.timestamp <= rangeMs), point];
}
