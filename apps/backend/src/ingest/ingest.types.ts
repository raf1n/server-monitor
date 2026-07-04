import type {
  AlertEvent,
  ContainerStats,
  DiskMount,
  MetricPoint,
  PortInfo,
  ProcessInfo,
  ServerStats,
} from '@server-monitor/shared';

export interface MetricsIngestJob extends Partial<Omit<ServerStats, 'serverId'>> {
  serverId: string;
  raw: Record<string, unknown>;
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

function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

function asLoadAvg(value: unknown): [number, number, number] {
  if (!Array.isArray(value)) return [0, 0, 0];
  return [asNumber(value[0]), asNumber(value[1]), asNumber(value[2])] as [number, number, number];
}

export function buildMetricsIngestJob(
  dto: { serverId: string } & Partial<Omit<MetricsIngestJob, 'raw' | 'serverId'>>,
  rawBody: Record<string, unknown>,
): MetricsIngestJob {
  return {
    serverId: dto.serverId,
    host: dto.host,
    name: dto.name,
    version: dto.version,
    intervalMs: dto.intervalMs,
    timestamp: dto.timestamp ?? Date.now(),
    cpu: asNumber(dto.cpu),
    memory: asNumber(dto.memory),
    memoryUsed: asNumber(dto.memoryUsed),
    memoryTotal: asNumber(dto.memoryTotal),
    disk: asNumber(dto.disk),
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
    raw: rawBody,
  };
}
