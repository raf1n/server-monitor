import type { LogReply, LogRequest } from "@server-monitor/shared";
import { readLog } from "./log-reader";

const REFRESH_MS = 3000;

/** Sends logs while an admin looks at them. */
export class LogRelay {
  private busy = false;

  constructor(
    private readonly send: (reply: LogReply) => Promise<LogRequest[]>,
    private readonly allowed: boolean,
    private readonly read = readLog,
    private readonly refreshMs = REFRESH_MS,
  ) {}

  async serve(wanted: LogRequest[]): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      while (wanted.length > 0) {
        let next: LogRequest[] = [];
        for (const request of wanted) {
          next = await this.send(
            this.allowed
              ? await this.read(request)
              : { ...request, status: "not_allowed", lines: [] },
          );
        }
        if (!this.allowed) return;
        await new Promise((resolve) => setTimeout(resolve, this.refreshMs));
        wanted = next;
      }
    } catch (err) {
      // The next report asks again if the log is still wanted.
      console.warn(`[logs] could not send a log: ${(err as Error).message}`);
    } finally {
      this.busy = false;
    }
  }
}
