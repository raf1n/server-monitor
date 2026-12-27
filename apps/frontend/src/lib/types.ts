export type {
  ServerStatus,
  Severity,
  ProcessStatus,
  ServerInfo,
  ProcessInfo,
  ContainerStats,
  DiskMount,
  AlertEvent,
  MetricPoint,
  PortInfo,
  ServerStats,
  SourceStatus,
  LogRequest,
  LogLine,
  LogReply,
} from "@server-monitor/shared";

export interface Thresholds {
  cpuCritical: number;
  cpuWarn: number;
  memCritical: number;
  memWarn: number;
  diskCritical: number;
}

export type TimeRange = "5m" | "1h" | "24h" | "7d";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** Chart ranges. `bucketMs` is the spacing of points, and matches the backend. */
export const TIME_RANGES: Record<
  TimeRange,
  { label: string; short: string; rangeMs: number; bucketMs: number }
> = {
  "5m": { label: "Last 5 minutes", short: "5 min", rangeMs: 5 * MINUTE, bucketMs: 5_000 },
  "1h": { label: "Last 1 hour", short: "1 hr", rangeMs: HOUR, bucketMs: MINUTE },
  "24h": { label: "Last 24 hours", short: "24 hrs", rangeMs: 24 * HOUR, bucketMs: 15 * MINUTE },
  "7d": { label: "Last 7 days", short: "7 days", rangeMs: 7 * 24 * HOUR, bucketMs: 2 * HOUR },
};
