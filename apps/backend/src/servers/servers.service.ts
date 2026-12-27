import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { ServerInfo } from '@server-monitor/shared';
import { Repository } from 'typeorm';
import { AlertEntity } from '../database/entities/alert.entity';
import { ApiKeyEntity } from '../database/entities/api-key.entity';
import { MetricSnapshotEntity } from '../database/entities/metric-snapshot.entity';
import { NotificationEntity } from '../database/entities/notification.entity';
import { ServerEntity } from '../database/entities/server.entity';
import { SettingsEntity } from '../database/entities/settings.entity';
import { UpdateServerDto } from '../dtos/servers.dto';
import { offlineAfterMs } from './offline-threshold';

@Injectable()
export class ServersService {
  private readonly logger = new Logger(ServersService.name);

  constructor(
    @InjectRepository(ServerEntity)
    private readonly serverRepo: Repository<ServerEntity>,
  ) {}

  /** Records a report. `recoveredAfterMs` is set when it ends an offline period. */
  async register(
    id: string,
    host?: string,
    name?: string,
    intervalMs?: number,
    agentVersion?: string,
  ): Promise<{ name: string; recoveredAfterMs: number | null; disabled?: boolean }> {
    try {
      const existing = await this.serverRepo.findOneBy({ id });
      const now = new Date();
      if (!existing) {
        await this.serverRepo.insert({
          id,
          name: name || id,
          host: host || 'unknown',
          status: 'online',
          intervalMs,
          agentVersion,
          lastSeen: now,
        });
        return { name: name || id, recoveredAfterMs: null };
      }

      const savedName = name || existing.name;
      if (existing.disabled) return { name: savedName, recoveredAfterMs: null, disabled: true };

      await this.serverRepo.update(id, {
        host: host || existing.host,
        name: savedName,
        status: 'online',
        lastSeen: now,
        intervalMs: intervalMs ?? existing.intervalMs,
        agentVersion: agentVersion ?? existing.agentVersion,
      });
      const recovered = existing.status === 'offline' && existing.lastSeen;
      return {
        name: existing.label || savedName,
        recoveredAfterMs: recovered ? now.getTime() - existing.lastSeen.getTime() : null,
      };
    } catch (err) {
      this.logger.warn(`Could not save status of ${id}: ${(err as Error).message}`);
      return { name: name || id, recoveredAfterMs: null };
    }
  }

  async getAll(): Promise<ServerInfo[]> {
    const servers = await this.serverRepo.find({ order: { name: 'ASC' } });
    return servers.map((server) => ({
      id: server.id,
      name: server.label || server.name,
      label: server.label ?? undefined,
      disabled: server.disabled,
      host: server.host,
      status: server.status === 'online' ? 'online' : 'offline',
      agentIntervalMs: server.intervalMs ?? undefined,
      agentVersion: server.agentVersion,
    }));
  }

  /** Online servers that missed their reports. Silence before `observingSince` is not counted. */
  async findSilent(observingSince: Date, now: Date): Promise<ServerEntity[]> {
    const online = await this.serverRepo.findBy({ status: 'online', disabled: false });
    return online.filter(({ lastSeen, intervalMs }) => {
      const silentSince = Math.max(lastSeen.getTime(), observingSince.getTime());
      return now.getTime() - silentSince >= offlineAfterMs(intervalMs);
    });
  }

  async update(id: string, { label, disabled }: UpdateServerDto): Promise<void> {
    const changes: Partial<ServerEntity> = {};
    if (label !== undefined) changes.label = label?.trim() || null;
    if (typeof disabled === 'boolean') {
      changes.disabled = disabled;
      // It was silent on purpose, so the wait for its next report starts now.
      if (!disabled) Object.assign(changes, { status: 'online', lastSeen: new Date() });
    }
    if (Object.keys(changes).length === 0) return;
    const { affected } = await this.serverRepo.update(id, changes);
    if (!affected) throw new NotFoundException('Server not found');
  }

  /** Deletes a server with its data, and revokes its keys so that its agent cannot add it again. */
  async remove(id: string): Promise<void> {
    await this.serverRepo.manager.transaction(async (db) => {
      const { affected } = await db.delete(ServerEntity, { id });
      if (!affected) throw new NotFoundException('Server not found');
      await db.update(ApiKeyEntity, { serverId: id }, { revoked: true });
      // TimescaleDB limits how many compressed rows one transaction may touch.
      await db.query('SET LOCAL timescaledb.max_tuples_decompressed_per_dml_transaction = 0');
      for (const entity of [
        MetricSnapshotEntity,
        AlertEntity,
        NotificationEntity,
        SettingsEntity,
      ]) {
        await db.delete(entity, { serverId: id });
      }
    });
    this.logger.log(`Server deleted: ${id}`);
  }

  async markOffline(id: string): Promise<void> {
    await this.serverRepo.update(id, { status: 'offline' });
  }
}
