import { Injectable, Logger, Optional, Inject } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, FindOptionsWhere, LessThan } from 'typeorm';
import { AlertEntity } from '../database/entities/alert.entity';
import { SettingsService } from '../settings/settings.service';
import { NotificationsService } from '../notifications/notifications.service';
import { StatsGateway } from '../websocket/stats.gateway';
import { REDIS_PUBLISHER } from '../redis/redis.module';
import { formatDuration } from '../common/format-duration';
import { offlineAfterMs } from '../servers/offline-threshold';
import { advance, IncidentEvent, IncidentState } from './metric-incident';
import type Redis from 'ioredis';

export interface Thresholds {
  cpuCritical: number;
  cpuWarn: number;
  memCritical: number;
  memWarn: number;
  diskCritical: number;
}

export interface MetricSample {
  serverId: string;
  name: string;
  timestamp: number;
  intervalMs?: number;
  cpu: number;
  memory: number;
  disk: number;
}

export interface RaiseAlertInput {
  serverId: string;
  title: string;
  message: string;
  severity: 'critical' | 'warning' | 'info';
  source: string;
  sourceId?: string;
}

type MetricKey = 'cpu' | 'memory' | 'disk';

const METRICS: Record<MetricKey, { label: string; alertTitle: string }> = {
  cpu: { label: 'CPU', alertTitle: 'High CPU usage' },
  memory: { label: 'Memory', alertTitle: 'High memory usage' },
  disk: { label: 'Disk', alertTitle: 'Disk almost full' },
};

const DEFAULT_SUSTAIN_MINUTES = 3;
const RECOVER_MS = 3 * 60_000;
const INCIDENT_TTL_SECONDS = 7 * 86_400;

const DEFAULT_THRESHOLDS: Thresholds = {
  cpuCritical: 85,
  cpuWarn: 70,
  memCritical: 90,
  memWarn: 80,
  diskCritical: 90,
};

@Injectable()
export class AlertsService {
  private readonly logger = new Logger(AlertsService.name);

  constructor(
    @InjectRepository(AlertEntity)
    private readonly alertRepo: Repository<AlertEntity>,
    @Inject(REDIS_PUBLISHER) private readonly redis: Redis,
    @Optional() private readonly settingsService?: SettingsService,
    @Optional() private readonly notificationsService?: NotificationsService,
    @Optional() private readonly statsGateway?: StatsGateway,
  ) {}

  async findAll(params: {
    serverId?: string;
    severity?: string;
    acknowledged?: boolean;
    limit?: number;
    offset?: number;
  }): Promise<AlertEntity[]> {
    const where: FindOptionsWhere<AlertEntity> = {};
    if (params.serverId) where.serverId = params.serverId;
    if (params.severity) where.severity = params.severity;
    if (params.acknowledged !== undefined) where.acknowledged = params.acknowledged;

    return await this.alertRepo.find({
      where,
      order: { timestamp: 'DESC' },
      take: Math.min(params.limit || 100, 500),
      skip: params.offset || 0,
    });
  }

  async count(params: {
    serverId?: string;
    acknowledged?: boolean;
    severity?: string;
  }): Promise<number> {
    const where: FindOptionsWhere<AlertEntity> = {};
    if (params.serverId) where.serverId = params.serverId;
    if (params.acknowledged !== undefined) where.acknowledged = params.acknowledged;
    if (params.severity) where.severity = params.severity;
    return await this.alertRepo.count({ where });
  }

  async findOne(id: string): Promise<AlertEntity | null> {
    return await this.alertRepo.findOneBy({ id });
  }

  async findBySourceId(sourceId: string): Promise<AlertEntity | null> {
    return await this.alertRepo.findOneBy({ sourceId });
  }

  async create(data: Partial<AlertEntity>): Promise<AlertEntity> {
    const alert = this.alertRepo.create({
      ...data,
      timestamp: data.timestamp || new Date(),
    });
    return await this.alertRepo.save(alert);
  }

  async acknowledge(id: string): Promise<AlertEntity | null> {
    await this.alertRepo.update(id, { acknowledged: true });
    return await this.findOne(id);
  }

  async acknowledgeAll(serverId?: string): Promise<number> {
    const where: FindOptionsWhere<AlertEntity> = { acknowledged: false };
    if (serverId) where.serverId = serverId;
    const result = await this.alertRepo.update(where, { acknowledged: true });
    return result.affected || 0;
  }

  async delete(id: string): Promise<boolean> {
    const result = await this.alertRepo.delete(id);
    return (result.affected || 0) > 0;
  }

  async deleteOld(before: Date): Promise<number> {
    const result = await this.alertRepo.delete({ timestamp: LessThan(before) });
    return result.affected || 0;
  }

  async loadThresholds(serverId?: string): Promise<Thresholds> {
    if (!this.settingsService) return { ...DEFAULT_THRESHOLDS };
    const t = { ...DEFAULT_THRESHOLDS };

    const read = async (key: string): Promise<number | null> => {
      const raw = await this.settingsService!.getWithFallback(key, serverId);
      if (raw) {
        const n = Number(raw);
        if (n > 0 && n <= 100) return n;
      }
      return null;
    };

    const cpuCrit = await read('threshold.cpu.critical');
    const cpuW = await read('threshold.cpu.warn');
    const memCrit = await read('threshold.mem.critical');
    const memW = await read('threshold.mem.warn');
    const diskCrit = await read('threshold.disk.critical');

    if (cpuCrit !== null) t.cpuCritical = cpuCrit;
    if (cpuW !== null) t.cpuWarn = cpuW;
    if (memCrit !== null) t.memCritical = memCrit;
    if (memW !== null) t.memWarn = memW;
    if (diskCrit !== null) t.diskCritical = diskCrit;

    // Legacy single criticalThreshold fallback for cpu/mem critical
    if (cpuCrit === null || memCrit === null) {
      const legacy = await this.settingsService.get('criticalThreshold');
      if (legacy) {
        const n = Number(legacy);
        if (n > 0 && n <= 100) {
          if (cpuCrit === null) t.cpuCritical = n;
          if (memCrit === null) t.memCritical = n;
          if (cpuW === null) t.cpuWarn = Math.max(n - 10, 30);
          if (memW === null) t.memWarn = Math.max(n - 10, 30);
        }
      }
    }

    // Legacy alert.threshold.disk fallback
    if (diskCrit === null) {
      const diskRaw = await this.settingsService.get('alert.threshold.disk');
      if (diskRaw) {
        const n = Number(diskRaw);
        if (n > 0 && n <= 100) t.diskCritical = n;
      }
    }

    return t;
  }

  private async loadSustainMs(serverId: string): Promise<number> {
    const raw = await this.settingsService?.getWithFallback('alert.sustain.minutes', serverId);
    const minutes = raw ? Number(raw) : NaN;
    return (minutes >= 0 ? minutes : DEFAULT_SUSTAIN_MINUTES) * 60_000;
  }

  /** Saves an alert, then notifies channels and open dashboards. Throws if saving fails. */
  async raise(input: RaiseAlertInput): Promise<AlertEntity> {
    const alert = await this.create({ ...input, acknowledged: false });

    this.notificationsService
      ?.dispatchFromAlert({
        id: alert.id,
        serverId: alert.serverId,
        title: alert.title,
        message: alert.message,
        severity: alert.severity,
      })
      .catch((err: Error) => this.logger.error(`Notification dispatch failed: ${err.message}`));

    this.statsGateway?.emitAlert(input.serverId, alert);
    return alert;
  }

  /** Raises an alert when a metric incident starts, escalates or ends. */
  async evaluateMetrics(sample: MetricSample): Promise<void> {
    const { serverId } = sample;
    const thresholds = await this.loadThresholds(serverId);
    const sustainMs = await this.loadSustainMs(serverId);
    const limits: Record<
      MetricKey,
      { warn: number | null; critical: number; sustainMs: number }
    > = {
      cpu: { warn: thresholds.cpuWarn, critical: thresholds.cpuCritical, sustainMs },
      memory: { warn: thresholds.memWarn, critical: thresholds.memCritical, sustainMs },
      disk: { warn: null, critical: thresholds.diskCritical, sustainMs: 0 },
    };

    const stateKey = `alert:incidents:${serverId}`;
    const stored = await this.redis.get(stateKey);
    const states: Partial<Record<MetricKey, IncidentState>> = stored ? JSON.parse(stored) : {};

    for (const metric of Object.keys(METRICS) as MetricKey[]) {
      const { state, event } = advance(states[metric] ?? null, {
        timestamp: sample.timestamp,
        value: sample[metric],
        recoverMs: RECOVER_MS,
        maxGapMs: offlineAfterMs(sample.intervalMs),
        ...limits[metric],
      });
      try {
        if (event) await this.raise(this.describe(metric, event, sample));
        states[metric] = state;
      } catch (err) {
        // Keep the old state so the next sample produces the event again.
        this.logger.warn(`Failed to create alert for ${serverId}: ${(err as Error).message}`);
      }
    }

    await this.redis.set(stateKey, JSON.stringify(states), 'EX', INCIDENT_TTL_SECONDS);
  }

  private describe(
    metric: MetricKey,
    event: IncidentEvent,
    sample: MetricSample,
  ): RaiseAlertInput {
    const { label, alertTitle } = METRICS[metric];
    const value = Math.round(sample[metric] * 10) / 10;
    const base = { serverId: sample.serverId, source: 'threshold.monitor' };

    if (event.type === 'resolve') {
      return {
        ...base,
        severity: 'info',
        title: `${label} usage back to normal on ${sample.name}`,
        message: `${label} is at ${value}% on ${sample.name}. It was high for ${formatDuration(event.durationMs)}.`,
      };
    }
    return {
      ...base,
      severity: event.level,
      title: `${alertTitle} on ${sample.name}`,
      message: `${label} is at ${value}% on ${sample.name}.`,
    };
  }
}
