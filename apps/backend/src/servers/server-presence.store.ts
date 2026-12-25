import { Injectable } from '@nestjs/common';
import { offlineAfterMs } from './offline-threshold';

export interface ServerPresence {
  id: string;
  name: string;
  host: string;
  region: string;
  status: 'online' | 'degraded' | 'offline';
  agentIntervalMs?: number;
  agentVersion?: string;
}

/** Servers seen since startup. Used for listing while the database is unavailable. */
@Injectable()
export class ServerPresenceStore {
  private readonly servers = new Map<string, Omit<ServerPresence, 'status'> & { lastSeen: number }>();

  upsert(id: string, host?: string, name?: string, intervalMs?: number, agentVersion?: string) {
    this.servers.set(id, {
      id,
      name: name || id,
      host: host || 'unknown',
      region: 'dynamic',
      lastSeen: Date.now(),
      agentIntervalMs: intervalMs,
      agentVersion,
    });
  }

  list(): ServerPresence[] {
    return Array.from(this.servers.values(), ({ lastSeen, ...server }) => ({
      ...server,
      status: Date.now() - lastSeen > offlineAfterMs(server.agentIntervalMs) ? 'offline' : 'online',
    }));
  }
}
