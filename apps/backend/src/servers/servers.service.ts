import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { LessThan, Repository } from 'typeorm';
import { ServerEntity } from '../database/entities/server.entity';
import { ServerPresence, ServerPresenceStore } from './server-presence.store';

@Injectable()
export class ServersService implements OnModuleDestroy {
  private readonly logger = new Logger(ServersService.name);
  private readonly staleInterval: ReturnType<typeof setInterval>;
  private dbOk = true;

  constructor(
    @InjectRepository(ServerEntity)
    private readonly serverRepo: Repository<ServerEntity>,
    private readonly presenceStore: ServerPresenceStore,
  ) {
    this.staleInterval = setInterval(() => void this.markStale(), 15_000);
  }

  onModuleDestroy() {
    clearInterval(this.staleInterval);
  }

  async register(
    id: string,
    host?: string,
    name?: string,
    intervalMs?: number,
    agentVersion?: string,
  ) {
    this.presenceStore.upsert(id, host, name, intervalMs, agentVersion);

    if (!this.dbOk) return;

    try {
      const existing = await this.serverRepo.findOneBy({ id });
      if (existing) {
        await this.serverRepo.update(id, {
          host: host || existing.host,
          name: name || existing.name,
          status: 'online',
          lastSeen: new Date(),
          intervalMs: intervalMs ?? existing.intervalMs,
          agentVersion: agentVersion ?? existing.agentVersion,
        });
      } else {
        await this.serverRepo.insert({
          id,
          name: name || id,
          host: host || 'unknown',
          region: 'dynamic',
          status: 'online',
          intervalMs,
          agentVersion,
          lastSeen: new Date(),
        });
      }
    } catch {
      this.dbOk = false;
      this.logger.warn('DB unavailable — using in-memory storage');
    }
  }

  async getById(id: string): Promise<ServerPresence | null> {
    const all = await this.getAll();
    return all.find((s) => s.id === id) || null;
  }

  async getAll(): Promise<ServerPresence[]> {
    if (this.dbOk) {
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
      } catch {
        this.dbOk = false;
        this.logger.warn('DB unavailable — using in-memory storage');
      }
    }

    return this.presenceStore.list();
  }

  private async markStale() {
    if (this.dbOk) {
      try {
        const threshold = new Date(Date.now() - 30_000);
        await this.serverRepo.update(
          { lastSeen: LessThan(threshold), status: 'online' },
          { status: 'offline' },
        );
        return;
      } catch {
        this.dbOk = false;
        this.logger.warn('DB unavailable — using in-memory storage');
      }
    }

    this.presenceStore.markStale(30_000);
  }
}
