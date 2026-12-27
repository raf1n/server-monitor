import { join } from "path";
import { config as loadEnv } from "dotenv";
import type { ServerStats, SourceStatus } from "@server-monitor/shared";
import { Collector } from "./collector";
import { LogRelay } from "./log-relay";
import { Sender } from "./sender";

// The installer writes agent.env next to agent.js.
loadEnv({ path: [join(__dirname, "agent.env"), ".env"] });

function parseArgs() {
  const args = process.argv.slice(2);
  const config = {
    serverId: process.env.SERVER_ID || "srv-prod-01",
    apiUrl: process.env.API_URL || "http://localhost:3300",
    apiKey: process.env.API_KEY || "",
    interval: Number(process.env.INTERVAL_MS) || 10000,
    maxRetries: Number(process.env.MAX_RETRIES) || 3,
    retryBackoff: Number(process.env.RETRY_BACKOFF) || 1000,
    allowLogs: process.env.ALLOW_LOGS === "true",
    check: false,
  };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    const next = args[i + 1];
    if (arg === "--server-id" || arg === "--id") {
      config.serverId = next;
      i++;
    } else if (arg === "--api-url" || arg === "--url") {
      config.apiUrl = next;
      i++;
    } else if (arg === "--api-key" || arg === "--key") {
      config.apiKey = next;
      i++;
    } else if (arg === "--interval") {
      const val = Number(next);
      if (isNaN(val) || val <= 0 || !isFinite(val)) {
        console.error("Error: --interval must be a positive number");
        process.exit(1);
      }
      config.interval = val;
      i++;
    } else if (arg === "--max-retries") {
      const val = Number(next);
      if (isNaN(val) || val < 0 || !isFinite(val)) {
        console.error("Error: --max-retries must be a non-negative number");
        process.exit(1);
      }
      config.maxRetries = val;
      i++;
    } else if (arg === "--retry-backoff") {
      const val = Number(next);
      if (isNaN(val) || val <= 0 || !isFinite(val)) {
        console.error("Error: --retry-backoff must be a positive number");
        process.exit(1);
      }
      config.retryBackoff = val;
      i++;
    } else if (arg === "--allow-logs") {
      config.allowLogs = true;
    } else if (arg === "--check") {
      config.check = true;
    } else if (arg === "--help" || arg === "-h") {
      console.log(`
Server Monitor Agent

Usage:
  node agent.js [options]

Options:
  --id, --server-id <id>         Unique server identifier (default: srv-prod-01)
  --url, --api-url <url>         Backend API URL (default: http://localhost:3300)
  --key, --api-key <key>         API key for authentication
  --interval <ms>                Metrics collection interval (default: 10000)
  --max-retries <n>              Send retry attempts before buffering (default: 3)
  --retry-backoff <ms>           Base retry backoff in ms (default: 1000)
  --allow-logs                   Let dashboard admins read PM2 and Docker logs (default: off)
  --check                        Send one report, print what the agent can see, and exit
  -h, --help                     Show this help

Environment variables (fallback):
  SERVER_ID, API_URL, API_KEY, INTERVAL_MS, MAX_RETRIES, RETRY_BACKOFF, ALLOW_LOGS
`);
      process.exit(0);
    }
  }
  return config;
}

const { serverId, apiUrl, apiKey, interval, maxRetries, retryBackoff, allowLogs, check } =
  parseArgs();

if (!apiKey) {
  console.error("Error: API key is required. Set API_KEY env var.");
  process.exit(1);
}

const isLocalhost = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/.test(apiUrl);
if (!isLocalhost && !apiUrl.startsWith("https://")) {
  console.error(
    "Error: API_URL must use HTTPS for non-localhost connections. Use https:// or http://localhost.",
  );
  process.exit(1);
}

const collector = new Collector(interval);
const sender = new Sender(apiUrl, apiKey, maxRetries, retryBackoff);
const logRelay = new LogRelay((reply) => sender.sendLog(serverId, reply), allowLogs);

let running = false;

async function tick() {
  if (running) return;
  running = true;
  try {
    await sender.flushBuffer();

    const stats = await collector.collect(serverId);

    const wantedLogs = await sender.send(stats);
    // Not awaited: it goes on for as long as an admin looks, and reports must not wait.
    void logRelay.serve(wantedLogs);
  } catch (err) {
    console.error(`[${new Date().toISOString()}] tick failed:`, (err as Error).message);
  } finally {
    running = false;
  }
}

function describe(status: SourceStatus | undefined, found: string, noPermission: string): string {
  if (status === "ok") return found;
  if (status === "not_running") return "not running here";
  if (status === "no_permission") return noPermission;
  return "did not answer";
}

async function runCheck(): Promise<void> {
  const stats: ServerStats = await collector.collect(serverId);
  try {
    await sender.sendOnce(stats);
  } catch (err) {
    // For network problems the useful part is the cause, such as ECONNREFUSED.
    const { message, cause } = err as Error & { cause?: NodeJS.ErrnoException };
    console.error(
      `Could not send a report to ${apiUrl}: ${cause?.code || cause?.message || message}`,
    );
    process.exit(1);
  }
  const pm2Apps = stats.processes.filter((p) => p.source === "pm2").length;
  console.log(`Report from "${serverId}" accepted by ${apiUrl}`);
  console.log(
    `  PM2:    ${describe(
      stats.pm2Status,
      `${pm2Apps} apps`,
      `${pm2Apps} apps, and another user's PM2 that this user may not read`,
    )}`,
  );
  console.log(
    `  Docker: ${describe(
      stats.dockerStatus,
      `${stats.containers?.length ?? 0} containers`,
      "no permission, this user is not in the docker group",
    )}`,
  );
  console.log(
    `  Logs:   ${allowLogs ? "can be read in the dashboard" : "private, allow with --allow-logs"}`,
  );
  process.exit(0);
}

let timer: NodeJS.Timeout | undefined;

function start(): void {
  console.log(
    `[${new Date().toISOString()}] Agent started — server: ${serverId}, backend: ${apiUrl}, interval: ${interval}ms`,
  );
  void tick();
  timer = setInterval(tick, interval);
}

if (check) void runCheck();
else start();

let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`Agent shutting down (${signal})`);
  clearInterval(timer);

  await sender.flushAndExit();
  process.exit(0);
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
