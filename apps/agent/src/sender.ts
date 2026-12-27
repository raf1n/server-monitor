import type { LogReply, LogRequest, ServerStats } from "@server-monitor/shared";
import { readFile, writeFile, mkdir } from "fs/promises";
import { dirname, join } from "path";

const MAX_BUFFER_SIZE = 60;
const MAX_LOG_REQUESTS = 5;

const BUFFER_FILE = process.env.BUFFER_FILE || join(__dirname, "buffer.json");

/** The backend will never accept this report, so sending it again is pointless. */
class RejectedError extends Error {}

/** The only thing the agent takes from the dashboard, so anything unexpected is ignored. */
export function parseLogRequests(value: unknown): LogRequest[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((v) => (v?.source === "pm2" || v?.source === "docker") && typeof v.id === "string")
    .slice(0, MAX_LOG_REQUESTS)
    .map(({ source, id }) => ({ source, id }));
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class Sender {
  private readonly url: string;
  private readonly apiKey: string;
  private readonly maxRetries: number;
  private readonly retryBackoff: number;
  private readonly buffer: ServerStats[] = [];

  constructor(url: string, apiKey: string, maxRetries = 3, retryBackoff = 1000) {
    this.url = `${url.replace(/\/$/, "")}/ingest`;
    this.apiKey = apiKey;
    this.maxRetries = maxRetries;
    this.retryBackoff = retryBackoff;
    this.loadBuffer().catch(() => {
      // Buffer restore is best-effort; start empty if it fails.
    });
  }

  async send(data: ServerStats): Promise<LogRequest[]> {
    for (let attempt = 0; attempt < this.maxRetries; attempt++) {
      try {
        return await this.sendOnce(data);
      } catch (err) {
        if (err instanceof RejectedError) throw err;
        const isLast = attempt === this.maxRetries - 1;
        if (isLast) {
          await this.bufferData(data);
          throw err;
        }
        const delay = this.retryBackoff * Math.pow(2, attempt) + Math.random() * 500;
        await sleep(delay);
      }
    }
    return [];
  }

  async flushBuffer(): Promise<void> {
    while (this.buffer.length > 0) {
      const data = this.buffer[0];
      try {
        await this.sendOnce(data);
      } catch (err) {
        // A refused report must not block the ones behind it.
        if (!(err instanceof RejectedError)) break;
        console.warn(`[sender] dropped a saved report: ${err.message}`);
      }
      this.buffer.shift();
      await this.persistBuffer();
    }
  }

  async flushAndExit(): Promise<void> {
    // On shutdown, send whatever's buffered once (best-effort) then exit.
    try {
      await this.flushBuffer();
    } catch {
      // ignore — we're exiting anyway
    }
  }

  private async loadBuffer(): Promise<void> {
    try {
      const raw = await readFile(BUFFER_FILE, "utf-8");
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        this.buffer.push(...parsed.slice(-MAX_BUFFER_SIZE));
      }
    } catch {
      // No buffer file yet or unreadable — start empty.
    }
  }

  private async bufferData(data: ServerStats): Promise<void> {
    this.buffer.push(data);
    if (this.buffer.length > MAX_BUFFER_SIZE) {
      this.buffer.shift();
    }
    await this.persistBuffer();
  }

  private async persistBuffer(): Promise<void> {
    try {
      await mkdir(dirname(BUFFER_FILE), { recursive: true });
      await writeFile(BUFFER_FILE, JSON.stringify(this.buffer), "utf-8");
    } catch (err) {
      console.warn(
        `[sender] Failed to persist buffer to ${BUFFER_FILE}: ${(err as Error).message}`,
      );
    }
  }

  /** Sends a report. Returns the logs that an admin is looking at. */
  async sendOnce(data: ServerStats): Promise<LogRequest[]> {
    return this.post(this.url, data);
  }

  /** Sends a log. Returns the logs that are still wanted. */
  async sendLog(serverId: string, reply: LogReply): Promise<LogRequest[]> {
    return this.post(`${this.url}/logs`, { serverId, ...reply });
  }

  private async post(url: string, data: unknown): Promise<LogRequest[]> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30_000);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": this.apiKey,
        },
        body: JSON.stringify(data),
        signal: controller.signal,
      });
      const body = (await res.json().catch(() => null)) as {
        message?: string;
        logs?: unknown;
      } | null;
      if (!res.ok) {
        const message = body?.message ?? res.statusText;
        const reason = `the backend answered ${res.status}: ${message}`;
        throw res.status === 400 || res.status === 413
          ? new RejectedError(reason)
          : new Error(reason);
      }
      return parseLogRequests(body?.logs);
    } finally {
      clearTimeout(timeout);
    }
  }
}
