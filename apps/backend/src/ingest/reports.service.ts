import { BadRequestException, Inject, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { ServerStats } from '@server-monitor/shared';
import type Redis from 'ioredis';
import { QueryFailedError, Repository } from 'typeorm';
import type { QueryDeepPartialEntity } from 'typeorm/query-builder/QueryPartialEntity';
import { AlertsService } from '../alerts/alerts.service';
import { AvailabilityService } from '../availability/availability.service';
import { formatDuration } from '../common/format-duration';
import { MetricSnapshotEntity } from '../database/entities/metric-snapshot.entity';
import { REDIS_CLIENT } from '../redis/redis.module';
import { ServersService } from '../servers/servers.service';
import { StatsGateway } from '../websocket/stats.gateway';
import { Pm2Event, Pm2State, watchPm2 } from './pm2-watch';

/** Exit code 0 is a normal finish, and 143 is what `docker stop` causes. */
function stoppedOnPurpose(status: string): boolean {
  return /^Exited \((0|143)\)/.test(status);
}

/** Postgres error codes that start with 22 mean that the data itself is wrong. */
function canNeverBeSaved(error: unknown): boolean {
  const code = error instanceof QueryFailedError && (error.driverError as { code?: string }).code;
  return typeof code === 'string' && code.startsWith('22');
}

/** Saves each report, raises alerts from it, and shows it on open dashboards. */
@Injectable()
export class ReportsService {
  private readonly logger = new Logger(ReportsService.name);
  /** The last report of each server that is still being handled. */
  private readonly busy = new Map<string, Promise<void>>();

  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @InjectRepository(MetricSnapshotEntity)
    private readonly snapshots: Repository<MetricSnapshotEntity>,
    private readonly servers: ServersService,
    private readonly alerts: AlertsService,
    private readonly availability: AvailabilityService,
    private readonly gateway: StatsGateway,
  ) {}

  /**
   * Fails when the report could not be saved, so that the agent keeps it and sends it again.
   * Reports of one server wait for each other, because alerts compare each with the one before.
   */
  async handle(report: ServerStats): Promise<void> {
    const { serverId } = report;
    const before = this.busy.get(serverId) ?? Promise.resolve();
    const current = before.catch(() => undefined).then(() => this.process(report));
    this.busy.set(serverId, current);
    try {
      await current;
    } finally {
      if (this.busy.get(serverId) === current) this.busy.delete(serverId);
    }
  }

  private async process(report: ServerStats): Promise<void> {
    const { serverId } = report;
    const { name, recoveredAfterMs, disabled } = await this.servers.register(
      serverId,
      report.host,
      report.name,
      report.intervalMs,
      report.version,
    );
    if (disabled) return;
    if (recoveredAfterMs !== null) {
      try {
        await this.availability.announceRecovery(serverId, name, recoveredAfterMs);
      } catch (e) {
        this.logger.warn(`Recovery alert failed for ${serverId}: ${(e as Error).message}`);
      }
    }
    await this.save(report);
    await this.evaluateAlerts(report, name);
    this.gateway.emitStats(report);
  }

  private async save(report: ServerStats): Promise<void> {
    // Fields without a column, such as the name and the PM2 status, are only shown live.
    const row = { ...report, timestamp: new Date(report.timestamp) };
    try {
      // An agent that got no answer sends a report again. It must not be saved twice.
      await this.snapshots
        .createQueryBuilder()
        .insert()
        .values(row as unknown as QueryDeepPartialEntity<MetricSnapshotEntity>)
        .orIgnore()
        .execute();
    } catch (error) {
      if (!canNeverBeSaved(error)) throw error;
      this.logger.warn(`Refused a report of ${report.serverId}: ${(error as Error).message}`);
      throw new BadRequestException('This report contains values that cannot be saved');
    }
  }

  private async evaluateAlerts(report: ServerStats, name: string): Promise<void> {
    try {
      await this.alerts.evaluateMetrics({
        serverId: report.serverId,
        name,
        timestamp: report.timestamp,
        intervalMs: report.intervalMs,
        cpu: report.cpu,
        memory: report.memory,
        disk: report.disk,
      });
    } catch (e) {
      this.logger.warn(`Alert evaluation failed for ${report.serverId}: ${(e as Error).message}`);
    }

    await this.evaluateContainerAlerts(report, name);

    try {
      await this.evaluatePm2Alerts(report, name);
    } catch (e) {
      // The old state was kept, so the next report raises the alert again.
      this.logger.warn(`PM2 alert failed for ${report.serverId}: ${(e as Error).message}`);
    }
  }

  private async evaluatePm2Alerts(report: ServerStats, name: string): Promise<void> {
    const stateKey = `pm2:apps:${report.serverId}`;
    const stored = await this.redis.get(stateKey);
    const previous: Pm2State = stored ? JSON.parse(stored) : {};
    const complete = report.pm2Status === 'ok' || report.pm2Status === 'not_running';
    const { state, events } = watchPm2(previous, report.processes, report.timestamp, complete);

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
      await this.alerts.raise({
        serverId: report.serverId,
        source: 'pm2.monitor',
        ...describe[event.type](event),
      });
    }
    await this.redis.set(stateKey, JSON.stringify(state), 'EX', 7 * 86_400);
  }

  private async evaluateContainerAlerts(report: ServerStats, name: string): Promise<void> {
    for (const c of report.containers ?? []) {
      const stateKey = `container:state:${report.serverId}:${c.id}`;
      const prevState = await this.redis.get(stateKey);

      // In Redis, so that a crash is also noticed after a restart of the backend.
      await this.redis.set(stateKey, c.state, 'EX', 86400);

      if (prevState === 'running' && c.state === 'exited' && !stoppedOnPurpose(c.status)) {
        try {
          await this.alerts.raise({
            serverId: report.serverId,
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
}
