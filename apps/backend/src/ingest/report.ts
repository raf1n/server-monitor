import { BadRequestException } from '@nestjs/common';
import type { ServerStats, SourceStatus } from '@server-monitor/shared';

const MINUTE = 60_000;
const SOURCE_STATUSES: unknown[] = ['ok', 'not_running', 'no_permission', 'error'];

function text(value: unknown, field: string): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') throw new BadRequestException(`${field} must be text`);
  return value;
}

function number(value: unknown, field: string, max = Number.MAX_SAFE_INTEGER): number {
  if (value === undefined || value === null) return 0;
  if (typeof value !== 'number' || !(value >= 0 && value <= max)) {
    throw new BadRequestException(`${field} must be a number from 0 to ${max}`);
  }
  return value;
}

function list<T>(value: unknown): T[] {
  return Array.isArray(value) ? value : [];
}

/** The agent's clock can be wrong. Unsent reports arrive later, but at most an hour is accepted. */
function time(value: unknown): number {
  const now = Date.now();
  const sent = typeof value === 'number' ? value : now;
  return sent < now - 60 * MINUTE || sent > now + 5 * MINUTE ? now : sent;
}

function sourceStatus(value: unknown): SourceStatus | undefined {
  return SOURCE_STATUSES.includes(value) ? (value as SourceStatus) : undefined;
}

/**
 * Turns what an agent sent into a report. This is the only place that checks the fields:
 * wrong numbers and texts are refused, and anything not listed here is dropped.
 */
export function readReport(body: Record<string, unknown>): ServerStats {
  const serverId = text(body.serverId, 'serverId');
  if (!serverId) throw new BadRequestException('serverId is required');
  const load = list(body.loadAvg).map((n) => (typeof n === 'number' ? n : 0));

  return {
    serverId,
    host: text(body.host, 'host'),
    name: text(body.name, 'name'),
    version: text(body.version, 'version'),
    intervalMs: Math.round(number(body.intervalMs, 'intervalMs')) || undefined,
    timestamp: time(body.timestamp),
    cpu: number(body.cpu, 'cpu', 100),
    memory: number(body.memory, 'memory', 100),
    memoryUsed: number(body.memoryUsed, 'memoryUsed'),
    memoryTotal: number(body.memoryTotal, 'memoryTotal'),
    disk: number(body.disk, 'disk', 100),
    diskUsed: number(body.diskUsed, 'diskUsed'),
    diskTotal: number(body.diskTotal, 'diskTotal'),
    networkIn: number(body.networkIn, 'networkIn'),
    networkOut: number(body.networkOut, 'networkOut'),
    activeProcesses: Math.round(number(body.activeProcesses, 'activeProcesses')),
    loadAvg: [load[0] ?? 0, load[1] ?? 0, load[2] ?? 0],
    uptime: Math.round(number(body.uptime, 'uptime')),
    mounts: list(body.mounts),
    processes: list(body.processes),
    containers: list(body.containers),
    ports: list(body.ports),
    dockerStatus: sourceStatus(body.dockerStatus),
    pm2Status: sourceStatus(body.pm2Status),
  };
}
