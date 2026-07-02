import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export interface ServerPresence {
  id: string;
  name: string;
  host: string;
  region: string;
  status: 'online' | 'degraded' | 'offline';
  agentIntervalMs?: number;
  agentVersion?: string;
}

interface DynamicServer extends ServerPresence {
  lastSeen: number;
}

const STATIC_SERVERS: Array<Omit<ServerPresence, 'status'>> = [
  {
    id: 'srv-prod-01',
    name: 'prod-web-01',
    host: '10.0.1.24',
    region: 'us-east-1',
  },
  {
    id: 'srv-prod-02',
    name: 'prod-api-02',
    host: '10.0.1.25',
    region: 'us-east-1',
  },
  {
    id: 'srv-stage-01',
    name: 'stage-worker-01',
    host: '10.0.2.10',
    region: 'us-west-2',
  },
  {
    id: 'srv-db-01',
    name: 'db-primary-01',
    host: '10.0.3.5',
    region: 'us-east-1',
  },
  {
    id: 'srv-edge-01',
    name: 'edge-cdn-01',
    host: '10.0.4.2',
    region: 'eu-west-1',
  },
];

@Injectable()
export class ServerPresenceStore {
  private memory = new Map<string, DynamicServer>();
  private readonly demoServersEnabled: boolean;

  constructor(private readonly configService: ConfigService) {
    this.demoServersEnabled =
      this.configService.get<string>('ENABLE_DEMO_SERVERS') === 'true' ||
      this.configService.get<string>('NODE_ENV') !== 'production';

    if (this.demoServersEnabled) {
      this.seedDemoServers();
    }
  }

  upsert(id: string, host?: string, name?: string, intervalMs?: number, agentVersion?: string) {
    this.memory.set(id, {
      id,
      name: name || id,
      host: host || 'unknown',
      region: 'dynamic',
      status: 'online',
      lastSeen: Date.now(),
      agentIntervalMs: intervalMs,
      agentVersion,
    });
  }

  getById(id: string): ServerPresence | null {
    const server = this.memory.get(id);
    if (!server) return null;
    return this.toView(server);
  }

  list(): ServerPresence[] {
    if (!this.demoServersEnabled) {
      return Array.from(this.memory.values()).map((server) => this.toView(server));
    }

    const now = Date.now();
    const merged = new Map<string, ServerPresence>();

    for (const s of STATIC_SERVERS) {
      const dyn = this.memory.get(s.id);
      merged.set(s.id, {
        ...s,
        status: dyn ? this.computeStatus(dyn.lastSeen, now, dyn.status) : 'offline',
        agentIntervalMs: dyn?.agentIntervalMs,
        agentVersion: dyn?.agentVersion,
      });
    }

    for (const server of this.memory.values()) {
      if (!merged.has(server.id)) {
        merged.set(server.id, this.toView(server, now));
      }
    }

    return Array.from(merged.values());
  }

  markStale(thresholdMs: number) {
    const threshold = Date.now() - thresholdMs;
    for (const server of this.memory.values()) {
      if (server.lastSeen < threshold) {
        server.status = 'offline';
      }
    }
  }

  private seedDemoServers() {
    for (const server of STATIC_SERVERS) {
      this.memory.set(server.id, { ...server, status: 'offline', lastSeen: 0 });
    }
  }

  private toView(server: DynamicServer, now = Date.now()): ServerPresence {
    return {
      id: server.id,
      name: server.name,
      host: server.host,
      region: server.region,
      status: this.computeStatus(server.lastSeen, now, server.status),
      agentIntervalMs: server.agentIntervalMs,
      agentVersion: server.agentVersion,
    };
  }

  private computeStatus(
    lastSeen: number,
    now: number,
    current: DynamicServer['status'],
  ): DynamicServer['status'] {
    return now - lastSeen > 30_000 ? 'offline' : current;
  }
}
