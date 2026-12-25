import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ServerEntity } from '../database/entities/server.entity';
import { offlineAfterMs } from './offline-threshold';
import { ServerPresence, ServerPresenceStore } from './server-presence.store';

@Injectable()
export class ServersService {
  private readonly logger = new Logger(ServersService.name);

  constructor(
    @InjectRepository(ServerEntity)
    private readonly serverRepo: Repository<ServerEntity>,
    private readonly presenceStore: ServerPresenceStore,
  ) {}

  /** Records a report. `recoveredAfterMs` is set when it ends an offline period. */
  async register(
    id: string,
    host?: string,
    name?: string,
    intervalMs?: number,
    agentVersion?: string,
  ): Promise<{ name: string; recoveredAfterMs: number | null }> {
    this.presenceStore.upsert(id, host, name, intervalMs, agentVersion);

    try {
      const existing = await this.serverRepo.findOneBy({ id });
      const now = new Date();
      if (!existing) {
        await this.serverRepo.insert({
          id,
          name: name || id,
          host: host || 'unknown',
          region: 'dynamic',
          status: 'online',
          intervalMs,
          agentVersion,
          lastSeen: now,
        });
        return { name: name || id, recoveredAfterMs: null };
      }

      const savedName = name || existing.name;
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
        name: savedName,
        recoveredAfterMs: recovered ? now.getTime() - existing.lastSeen.getTime() : null,
      };
    } catch (err) {
      this.logger.warn(`Could not save status of ${id}: ${(err as Error).message}`);
      return { name: name || id, recoveredAfterMs: null };
    }
  }

  async getById(id: string): Promise<ServerPresence | null> {
    const all = await this.getAll();
    return all.find((s) => s.id === id) || null;
  }

  async getAll(): Promise<ServerPresence[]> {
    try {
      const dbServers = await this.serverRepo.find({
        order: { name: 'ASC' },
      });
      if (dbServers.length > 0) {
        return dbServers.map((server) => ({
          id: server.id,
          name: server.name,
          host: server.host,
          region: server.region,
          status: server.status as 'online' | 'degraded' | 'offline',
          agentIntervalMs: server.intervalMs ?? undefined,
          agentVersion: server.agentVersion,
        }));
      }
    } catch (err) {
      this.logger.warn(`Listing servers from memory: ${(err as Error).message}`);
    }

    return this.presenceStore.list();
  }

  /** Online servers that missed their reports. Silence before `observingSince` is not counted. */
  async findSilent(observingSince: Date, now: Date): Promise<ServerEntity[]> {
    const online = await this.serverRepo.findBy({ status: 'online' });
    return online.filter(({ lastSeen, intervalMs }) => {
      const silentSince = Math.max(lastSeen.getTime(), observingSince.getTime());
      return now.getTime() - silentSince >= offlineAfterMs(intervalMs);
    });
  }

  async markOffline(id: string): Promise<void> {
    await this.serverRepo.update(id, { status: 'offline' });
  }
}
