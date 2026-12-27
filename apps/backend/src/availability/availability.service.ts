import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import type Redis from 'ioredis';
import { AlertsService } from '../alerts/alerts.service';
import { formatDuration } from '../common/format-duration';
import { REDIS_PUBLISHER } from '../redis/redis.module';
import { ServersService } from '../servers/servers.service';

const SWEEP_INTERVAL_MS = 15_000;

/** Detects servers that stop reporting, and announces when they return. */
@Injectable()
export class AvailabilityService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AvailabilityService.name);
  private timer?: ReturnType<typeof setInterval>;
  private sweeping = false;

  /**
   * Silence only counts from this moment. It moves forward whenever this
   * backend could not have seen reports (startup, Redis or database outage),
   * so our own downtime is never blamed on the servers.
   */
  private observingSince = new Date();

  constructor(
    private readonly servers: ServersService,
    private readonly alerts: AlertsService,
    @Inject(REDIS_PUBLISHER) private readonly redis: Redis,
  ) {}

  onModuleInit() {
    this.timer = setInterval(() => void this.sweep(), SWEEP_INTERVAL_MS);
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  async sweep(now = new Date()): Promise<void> {
    if (this.sweeping) return;
    this.sweeping = true;
    try {
      if (this.redis.status !== 'ready') throw new Error('Redis is not connected');

      for (const server of await this.servers.findSilent(this.observingSince, now)) {
        const name = server.label || server.name;
        const lastSeen = server.lastSeen.toISOString().slice(0, 16).replace('T', ' ');
        // Alert first: if saving it fails, the server is still "online" and the next sweep retries.
        await this.alerts.raise({
          serverId: server.id,
          title: `${name} is down`,
          message: `${name} stopped reporting. Last seen ${lastSeen} UTC.`,
          severity: 'critical',
          source: 'availability.monitor',
        });
        await this.servers.markOffline(server.id);
      }
    } catch (err) {
      this.observingSince = now;
      this.logger.warn(`Availability check skipped: ${(err as Error).message}`);
    } finally {
      this.sweeping = false;
    }
  }

  async announceRecovery(serverId: string, name: string, awayMs: number): Promise<void> {
    await this.alerts.raise({
      serverId,
      title: `${name} is back`,
      message: `${name} is reporting again after ${formatDuration(awayMs)}.`,
      severity: 'info',
      source: 'availability.monitor',
    });
  }
}
