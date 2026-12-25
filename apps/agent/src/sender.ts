import type { ServerStats } from "@server-monitor/shared";
import { readFile, writeFile, mkdir } from "fs/promises";
import { dirname, join } from "path";

const MAX_BUFFER_SIZE = 60;

const BUFFER_FILE = process.env.BUFFER_FILE || join(__dirname, "buffer.json");

/** The backend will never accept this report, so sending it again is pointless. */
class RejectedError extends Error {}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class Sender {
  private readonly url: string;
  private readonly apiKey: string;
  private readonly maxRetries: number;
  private readonly retryBackoff: number;
  private readonly buffer: ServerStats[] = [];

  constructor(
    url: string,
    apiKey: string,
    maxRetries = 3,
    retryBackoff = 1000,
  ) {
    this.url = `${url.replace(/\/$/, "")}/ingest`;
    this.apiKey = apiKey;
    this.maxRetries = maxRetries;
    this.retryBackoff = retryBackoff;
    this.loadBuffer().catch(() => {
      // Buffer restore is best-effort; start empty if it fails.
    });
  }

  async send(data: ServerStats): Promise<void> {
    for (let attempt = 0; attempt < this.maxRetries; attempt++) {
      try {
        await this.sendOnce(data);
        return;
      } catch (err) {
        if (err instanceof RejectedError) throw err;
        const isLast = attempt === this.maxRetries - 1;
        if (isLast) {
          await this.bufferData(data);
          throw err;
        }
        const delay =
          this.retryBackoff * Math.pow(2, attempt) + Math.random() * 500;
        await sleep(delay);
      }
    }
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

  async sendOnce(data: ServerStats): Promise<void> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30_000);
    try {
      const res = await fetch(this.url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": this.apiKey,
        },
        body: JSON.stringify(data),
        signal: controller.signal,
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { message?: string } | null;
        const message = body?.message ?? res.statusText;
        const reason = `the backend answered ${res.status}: ${message}`;
        throw res.status === 400 || res.status === 413
          ? new RejectedError(reason)
          : new Error(reason);
      }
    } finally {
      clearTimeout(timeout);
    }
  }
}
