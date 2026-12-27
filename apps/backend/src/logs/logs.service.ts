import { Injectable } from '@nestjs/common';
import type { LogReply, LogRequest } from '@server-monitor/shared';

/** An open log viewer asks again every few seconds, so this only has to outlast slow agents. */
const WANTED_MS = 30_000;
const MAX_PER_SERVER = 5;

interface Viewing {
  request: LogRequest;
  until: number;
  reply: LogReply | null;
}

/**
 * Passes logs from agents to the admins looking at them.
 *
 * Logs can hold private data, so they only live in this process, and only while someone looks:
 * not in the database, and not in Redis, which writes to disk.
 */
@Injectable()
export class LogsService {
  private readonly viewings = new Map<string, Map<string, Viewing>>();

  /** Asks for a log. `isNew` is false while the same log stays open. */
  view(serverId: string, { source, id }: LogRequest): { reply: LogReply | null; isNew: boolean } {
    const open = this.open(serverId);
    const key = `${source}:${id}`;
    const known = open.get(key);
    // Added again at the end, so that the first one is the one unused for longest.
    open.delete(key);
    if (open.size >= MAX_PER_SERVER) open.delete([...open.keys()][0]);

    const viewing = known ?? { request: { source, id }, until: 0, reply: null };
    viewing.until = Date.now() + WANTED_MS;
    open.set(key, viewing);
    this.viewings.set(serverId, open);
    // So that nothing stays behind when nobody asks again.
    setTimeout(() => this.open(serverId), WANTED_MS + 1).unref();
    return { reply: viewing.reply, isNew: !known };
  }

  wanted(serverId: string): LogRequest[] {
    return [...this.open(serverId).values()].map(({ request }) => request);
  }

  /** Keeps a log until nobody looks at it. One that nobody asked for is dropped. */
  answer(serverId: string, { source, id, status, lines }: LogReply): void {
    const viewing = this.open(serverId).get(`${source}:${id}`);
    if (viewing) viewing.reply = { source, id, status, lines };
  }

  /** What is being viewed on a server, without what has expired. */
  private open(serverId: string): Map<string, Viewing> {
    const open = this.viewings.get(serverId) ?? new Map<string, Viewing>();
    for (const [key, { until }] of open) if (until <= Date.now()) open.delete(key);
    if (open.size === 0) this.viewings.delete(serverId);
    return open;
  }
}
