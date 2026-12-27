import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DeepPartial, Repository } from 'typeorm';
import { REDIS_PUBLISHER } from '../redis/redis.module';
import { ServersService } from '../servers/servers.service';
import { MetricSnapshotEntity } from '../database/entities/metric-snapshot.entity';
import { AlertsService } from '../alerts/alerts.service';
import { AvailabilityService } from '../availability/availability.service';
import type {
  AlertEvent,
  ContainerStats,
  DiskMount,
  MetricPoint,
  PortInfo,
  ProcessInfo,
  SourceStatus,
} from '@server-monitor/shared';
import type { MetricsIngestJob } from '../ingest/ingest.types';
import type Redis from 'ioredis';
import { formatDuration } from '../common/format-duration';
import { Pm2Event, Pm2State, watchPm2 } from './pm2-watch';

type NormalizedMetrics = {
  serverId: string;
  host?: string;
  name?: string;
  version?: string;
  intervalMs?: number;
  timestamp: number;
  cpu: number;
  memory: number;
  memoryUsed: number;
  memoryTotal: number;
  disk: number;
  diskUsed: number;
  diskTotal: number;
  networkIn: number;
  networkOut: number;
  activeProcesses: number;
  loadAvg: [number, number, number];
  uptime: number;
  mounts: DiskMount[];
  processes: ProcessInfo[];
  containers: ContainerStats[];
  dockerStatus?: SourceStatus;
  pm2Status?: SourceStatus;
  ports: PortInfo[];
  history: MetricPoint[];
  alerts: AlertEvent[];
};

/** Exit code 0 is a normal finish, and 143 is what `docker stop` causes. */
function stoppedOnPurpose(status: string): boolean {
  return /^Exited \((0|143)\)/.test(status);
}

// One job at a time: alert state is read, advanced and written per sample.
@Processor('metrics-ingest', { concurrency: 1 })
@Injectable()
export class MetricsProcessor extends WorkerHost {
  private readonly logger = new Logger(MetricsProcessor.name);

  constructor(
    @Inject(REDIS_PUBLISHER) private readonly redisPub: Redis,
    private readonly servers: ServersService,
    @InjectRepository(MetricSnapshotEntity)
    private readonly metricRepo?: Repository<MetricSnapshotEntity>,
    private readonly alertsService?: AlertsService,
    private readonly availability?: AvailabilityService,
  ) {
    super();
  }

  async process(job: Job<MetricsIngestJob>): Promise<void> {
    const data = this.normalize(job.data);
    const serverId = data.serverId;
    if (!serverId) return;

    const { name, recoveredAfterMs, disabled } = await this.servers.register(
      serverId,
      data.host,
      data.name,
      data.intervalMs,
      data.version,
    );
    if (disabled) return;
    if (recoveredAfterMs !== null) {
      try {
        await this.availability?.announceRecovery(serverId, name, recoveredAfterMs);
      } catch (e) {
        this.logger.warn(`Recovery alert failed for ${serverId}: ${(e as Error).message}`);
      }
    }

    await this.persistSnapshot(data);

    await this.evaluateAlerts(data, name);

    await this.publishStats(data);
  }

  async onApplicationShutdown(): Promise<void> {
    await this.worker?.close();
  }

  private normalize(data: MetricsIngestJob): NormalizedMetrics {
    return {
      serverId: data.serverId,
      host: data.host,
      name: data.name,
      version: data.version,
      intervalMs: data.intervalMs,
      timestamp: this.sanitizeTimestamp(data.timestamp),
      cpu: this.asPercent(data.cpu),
      memory: this.asPercent(data.memory),
      memoryUsed: this.asNumber(data.memoryUsed),
      memoryTotal: this.asNumber(data.memoryTotal),
      disk: this.asPercent(data.disk),
      diskUsed: this.asNumber(data.diskUsed),
      diskTotal: this.asNumber(data.diskTotal),
      networkIn: this.asNumber(data.networkIn),
      networkOut: this.asNumber(data.networkOut),
      activeProcesses: this.asNumber(data.activeProcesses),
      loadAvg: this.asLoadAvg(data.loadAvg),
      uptime: this.asNumber(data.uptime),
      mounts: Array.isArray(data.mounts) ? (data.mounts as DiskMount[]) : [],
      processes: Array.isArray(data.processes) ? (data.processes as ProcessInfo[]) : [],
      containers: Array.isArray(data.containers) ? (data.containers as ContainerStats[]) : [],
      dockerStatus: data.dockerStatus,
      pm2Status: data.pm2Status,
      ports: Array.isArray(data.ports) ? (data.ports as PortInfo[]) : [],
      history: Array.isArray(data.history) ? (data.history as MetricPoint[]) : [],
      alerts: Array.isArray(data.alerts) ? (data.alerts as AlertEvent[]) : [],
    };
  }

  private async persistSnapshot(data: NormalizedMetrics): Promise<void> {
    if (!this.metricRepo) return;

    const snapshot: DeepPartial<MetricSnapshotEntity> = {
      serverId: data.serverId,
      cpu: data.cpu,
      memory: data.memory,
      memoryUsed: data.memoryUsed,
      memoryTotal: data.memoryTotal,
      disk: data.disk,
      diskUsed: data.diskUsed,
      diskTotal: data.diskTotal,
      networkIn: data.networkIn,
      networkOut: data.networkOut,
      activeProcesses: data.activeProcesses,
      loadAvg: data.loadAvg,
      uptime: data.uptime,
      mounts: data.mounts as unknown as Record<string, unknown>[],
      processes: data.processes as unknown as Record<string, unknown>[],
      containers: data.containers as unknown as Record<string, unknown>[],
      ports: data.ports as unknown as Record<string, unknown>[],
      timestamp: new Date(data.timestamp),
    };

    // Idempotent insert: the unique (serverId, timestamp) index + orIgnore makes
    // BullMQ retries (attempts: 3) safe — no duplicate rows. DB errors are NOT
    // swallowed so the job actually retries instead of silently dropping metrics.

    await this.metricRepo
      .createQueryBuilder()
      .insert()
      .into(MetricSnapshotEntity)
      .values(snapshot as any)
      .orIgnore()
      .execute();
  }

  private async evaluateAlerts(data: NormalizedMetrics, name: string): Promise<void> {
    if (!this.alertsService) return;

    try {
      await this.alertsService.evaluateMetrics({
        serverId: data.serverId,
        name,
        timestamp: data.timestamp,
        intervalMs: data.intervalMs,
        cpu: data.cpu,
        memory: data.memory,
        disk: data.disk,
      });
    } catch (e) {
      this.logger.warn(`Alert evaluation failed for ${data.serverId}: ${(e as Error).message}`);
    }

    await this.evaluateContainerAlerts(data, name);

    try {
      await this.evaluatePm2Alerts(data, name);
    } catch (e) {
      // The old state was kept, so the next report raises the alert again.
      this.logger.warn(`PM2 alert failed for ${data.serverId}: ${(e as Error).message}`);
    }
  }

  private async evaluatePm2Alerts(data: NormalizedMetrics, name: string): Promise<void> {
    if (!this.alertsService) return;

    const stateKey = `pm2:apps:${data.serverId}`;
    const stored = await this.redisPub.get(stateKey);
    const previous: Pm2State = stored ? JSON.parse(stored) : {};
    const complete = data.pm2Status === 'ok' || data.pm2Status === 'not_running';
    const { state, events } = watchPm2(previous, data.processes, data.timestamp, complete);

    const describe: Record<
      Pm2Event['type'],
      (e: Pm2Event) => { severity: 'critical' | 'info'; title: string; message: string }
    > = {
      crashed: (e) => ({
        severity: 'critical',
        title: `PM2 app ${e.app} crashed on ${name}`,
        message: `${e.app} is not running on ${name}. See why with: pm2 logs ${e.app} --err`,
      }),
      restarting: (e) => ({
        severity: 'critical',
        title: `PM2 app ${e.app} keeps restarting on ${name}`,
        message: `${e.app} restarted ${e.restarts} times within 5 minutes on ${name}. See why with: pm2 logs ${e.app} --err`,
      }),
      stable: (e) => ({
        severity: 'info',
        title: `PM2 app ${e.app} is stable again on ${name}`,
        message: `${e.app} runs without restarts again on ${name}, ${formatDuration(e.durationMs)} after the problem started.`,
      }),
    };
    for (const event of events) {
      await this.alertsService.raise({
        serverId: data.serverId,
        source: 'pm2.monitor',
        ...describe[event.type](event),
      });
    }
    await this.redisPub.set(stateKey, JSON.stringify(state), 'EX', 7 * 86_400);
  }

  private async evaluateContainerAlerts(data: NormalizedMetrics, name: string): Promise<void> {
    if (!this.alertsService || !data.containers) return;

    for (const c of data.containers) {
      const stateKey = `container:state:${data.serverId}:${c.id}`;
      const prevState = await this.redisPub.get(stateKey);

      // Persist current state to Redis (TTL 24h) so crash detection survives
      // worker restarts and is shared across replicas.
      await this.redisPub.set(stateKey, c.state, 'EX', 86400);

      if (prevState === 'running' && c.state === 'exited' && !stoppedOnPurpose(c.status)) {
        try {
          await this.alertsService.raise({
            serverId: data.serverId,
            title: `Container crashed: ${c.name}`,
            message: `Container ${c.name} (${c.image}) exited unexpectedly on ${name}. Status: ${c.status}`,
            severity: 'warning',
            source: 'container.monitor',
            sourceId: `container-crash-${c.id}`,
          });
        } catch (e) {
          this.logger.warn(`Container alert failed for ${c.name}: ${(e as Error).message}`);
        }
      }
    }
  }

  private async publishStats(data: NormalizedMetrics): Promise<void> {
    const channel = `stats:${data.serverId}`;
    await this.redisPub.publish(channel, JSON.stringify(data));
  }

  private asNumber(value: unknown): number {
    return typeof value === 'number' && Number.isFinite(value) ? value : 0;
  }

  private asPercent(value: unknown): number {
    const n = this.asNumber(value);
    return Math.min(100, Math.max(0, n));
  }

  private sanitizeTimestamp(value: unknown): number {
    const now = Date.now();
    const n = typeof value === 'number' && Number.isFinite(value) ? value : now;
    // Clamp to sane range: not more than 1h in the past, not more than 5m in the future.
    if (n < now - 60 * 60 * 1000 || n > now + 5 * 60 * 1000) return now;
    return n;
  }

  private asLoadAvg(value: unknown): [number, number, number] {
    if (!Array.isArray(value)) return [0, 0, 0];
    return [this.asNumber(value[0]), this.asNumber(value[1]), this.asNumber(value[2])] as [
      number,
      number,
      number,
    ];
  }
}
