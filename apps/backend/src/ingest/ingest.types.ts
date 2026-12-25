import type {
  AlertEvent,
  ContainerStats,
  DiskMount,
  MetricPoint,
  PortInfo,
  ProcessInfo,
  ServerStats,
  SourceStatus,
} from '@server-monitor/shared';

export interface MetricsIngestJob extends Partial<Omit<ServerStats, 'serverId'>> {
  serverId: string;
  mounts?: DiskMount[];
  processes?: ProcessInfo[];
  containers?: ContainerStats[];
  ports?: PortInfo[];
  history?: MetricPoint[];
  alerts?: AlertEvent[];
}

function asNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function asPercent(value: unknown, fallback = 0): number {
  const n = asNumber(value, fallback);
  return Math.min(100, Math.max(0, n));
}

function sanitizeTimestamp(value: unknown): number {
  const now = Date.now();
  const n = asNumber(value, now);
  // Clamp to sane range: not more than 1h in the past, not more than 5m in the future.
  if (n < now - 60 * 60 * 1000 || n > now + 5 * 60 * 1000) return now;
  return n;
}

function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

function asLoadAvg(value: unknown): [number, number, number] {
  if (!Array.isArray(value)) return [0, 0, 0];
  return [asNumber(value[0]), asNumber(value[1]), asNumber(value[2])] as [number, number, number];
}

const SOURCE_STATUSES: unknown[] = ['ok', 'not_running', 'no_permission', 'error'];

function asSourceStatus(value: unknown): SourceStatus | undefined {
  return SOURCE_STATUSES.includes(value) ? (value as SourceStatus) : undefined;
}

export function buildMetricsIngestJob(
  dto: { serverId: string } & Partial<Omit<MetricsIngestJob, 'serverId'>>,
  rawBody: Record<string, unknown>,
): MetricsIngestJob {
  return {
    serverId: dto.serverId,
    host: dto.host,
    name: dto.name,
    version: dto.version,
    intervalMs: dto.intervalMs,
    timestamp: sanitizeTimestamp(dto.timestamp),
    cpu: asPercent(dto.cpu),
    memory: asPercent(dto.memory),
    memoryUsed: asNumber(dto.memoryUsed),
    memoryTotal: asNumber(dto.memoryTotal),
    disk: asPercent(dto.disk),
    diskUsed: asNumber(dto.diskUsed),
    diskTotal: asNumber(dto.diskTotal),
    networkIn: asNumber(dto.networkIn),
    networkOut: asNumber(dto.networkOut),
    activeProcesses: asNumber(dto.activeProcesses),
    loadAvg: asLoadAvg(dto.loadAvg),
    uptime: asNumber(dto.uptime),
    mounts: asArray<DiskMount>(rawBody.mounts),
    processes: asArray<ProcessInfo>(rawBody.processes),
    containers: asArray<ContainerStats>(rawBody.containers),
    ports: asArray<PortInfo>(rawBody.ports),
    history: asArray<MetricPoint>(rawBody.history),
    alerts: asArray<AlertEvent>(rawBody.alerts),
    dockerStatus: asSourceStatus(rawBody.dockerStatus),
    pm2Status: asSourceStatus(rawBody.pm2Status),
  };
}
