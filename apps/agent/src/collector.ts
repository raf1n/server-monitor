import si from "systeminformation";
import os from "os";
import { exec } from "child_process";
import { promisify } from "util";
import type {
  ServerStats,
  DiskMount,
  MetricPoint,
  ProcessInfo,
  PortInfo,
  ContainerStats,
} from "@server-monitor/shared";
import { collectPm2Processes } from "./pm2-collector";
import { collectSystemProcesses } from "./system-collector";
import { version as agentVersion } from "../package.json";

// Collection config
const HISTORY_SIZE = 60;
const BYTES_TO_KB = 1024;
const CPU_CORES = os.cpus().length;

function parseBytes(val: unknown): number | null {
  if (typeof val === "number") return val;
  if (typeof val !== "string") return null;
  const match = val.match(/^([\d.]+)\s*([KMGT]?B)?$/i);
  if (!match) return null;
  const num = parseFloat(match[1]);
  const unit = (match[2] || "B").toUpperCase();
  const units: Record<string, number> = {
    B: 1,
    KB: 1024,
    MB: 1024 ** 2,
    GB: 1024 ** 3,
    TB: 1024 ** 4,
  };
  return Math.round(num * (units[unit] || 1));
}

const PHYSICAL_FS_TYPES = new Set([
  "ext4",
  "ext3",
  "ext2",
  "xfs",
  "btrfs",
  "zfs",
  "apfs",
  "hfs",
  "hfs+",
  "ntfs",
  "vfat",
  "exfat",
  "fuseblk",
]);

const execAsync = promisify(exec);

async function resolveProcessName(pid: number | null): Promise<string> {
  if (pid === null || pid <= 0) return "";
  try {
    const { stdout } = await execAsync(`ps -p ${pid} -o comm=`, {
      timeout: 3000,
    });
    return stdout.trim();
  } catch {
    return "";
  }
}

export class Collector {
  private history: MetricPoint[] = [];
  private hostname = os.hostname();
  readonly intervalMs: number;

  constructor(intervalMs: number) {
    this.intervalMs = intervalMs;
  }

  async collect(serverId: string): Promise<ServerStats> {
    const [cpuLoad, mem, fsSize, netStats, netConns, time] = await Promise.all([
      si.currentLoad(),
      si.mem(),
      si.fsSize(),
      si.networkStats(),
      si.networkConnections(),
      si.time(),
    ]);
    const pm2Processes = await collectPm2Processes();

    const cpuPct = Math.round(cpuLoad.currentLoad * 10) / 10;
    const memPct =
      Math.round(((mem.total - mem.available) / mem.total) * 100 * 10) / 10;

    const physicalDisks = fsSize.filter((d) =>
      PHYSICAL_FS_TYPES.has(d.type.toLowerCase()),
    );
    const totalDisk = physicalDisks.reduce((s, d) => s + d.size, 0);
    const usedDisk = physicalDisks.reduce((s, d) => s + d.used, 0);
    const diskPct =
      totalDisk > 0 ? Math.round((usedDisk / totalDisk) * 100 * 10) / 10 : 0;

    const mounts: DiskMount[] = physicalDisks.map((d) => ({
      mount: d.mount,
      used: d.size > 0 ? Math.round((d.used / d.size) * 100) : 0,
      total: d.size,
    }));

    const netIn = netStats.reduce((s, n) => s + (n.rx_sec || 0), 0);
    const netOut = netStats.reduce((s, n) => s + (n.tx_sec || 0), 0);

    const now = Date.now();

    const point: MetricPoint = {
      timestamp: now,
      cpu: cpuPct,
      memory: memPct,
      disk: diskPct,
      networkIn: Math.round(netIn / BYTES_TO_KB),
      networkOut: Math.round(netOut / BYTES_TO_KB),
    };

    this.history = [...this.history.slice(-(HISTORY_SIZE - 1)), point];

    const [load1, load5, load15] = os.loadavg();

    const { list: systemProcesses, total: totalSystemProcesses } =
      await collectSystemProcesses(mem.total, CPU_CORES);

    const pm2Online = pm2Processes.filter((p) => p.status === "online").length;
    const activeProcesses = totalSystemProcesses + pm2Online;

    const pm2WithSource: ProcessInfo[] = pm2Processes.map((p) => ({
      ...p,
      source: "pm2" as const,
    }));

    const allProcesses = [...systemProcesses, ...pm2WithSource];

    const { containers, dockerAvailable } = await this.collectDocker();

    const ports: PortInfo[] = await Promise.all(
      netConns
        .filter((c) => c.state === "LISTEN")
        .map(async (c) => ({
          localPort: Number(c.localPort) || 0,
          localAddress: c.localAddress || "0.0.0.0",
          protocol: c.protocol || "tcp",
          state: c.state,
          pid: c.pid ?? null,
          process: c.process || (await resolveProcessName(c.pid ?? null)),
        })),
    );
    const sortedPorts = ports
      .filter((p) => p.localPort > 0)
      .sort((a, b) => a.localPort - b.localPort);

    return {
      serverId,
      intervalMs: this.intervalMs,
      timestamp: now,
      host: this.hostname,
      version: agentVersion,
      name: this.hostname,
      cpu: cpuPct,
      memory: memPct,
      memoryUsed: mem.total - mem.available,
      memoryTotal: mem.total,
      disk: diskPct,
      diskUsed: usedDisk,
      diskTotal: totalDisk,
      networkIn: Math.round(netIn / BYTES_TO_KB),
      networkOut: Math.round(netOut / BYTES_TO_KB),
      activeProcesses,
      loadAvg: [load1, load5, load15] as [number, number, number],
      uptime: Math.floor(time.uptime),
      mounts,
      processes: allProcesses,
      containers,
      dockerAvailable,
      history: this.history,
      ports: sortedPorts,
      alerts: [],
    };
  }

  /**
   * Docker collection in isolation: a hung or permission-denied socket is
   * reported via dockerAvailable:false and never blocks core metrics.
   * All calls are batched and time-limited.
   */
  private async collectDocker(): Promise<{
    containers: ContainerStats[];
    dockerAvailable: boolean;
  }> {
    const DOCKER_TIMEOUT_MS = 10_000;
    const withTimeout = <T>(p: Promise<T>): Promise<T> =>
      Promise.race([
        p,
        new Promise<never>((_, reject) =>
          setTimeout(
            () =>
              reject(
                new Error(
                  `Docker operation timed out after ${DOCKER_TIMEOUT_MS}ms`,
                ),
              ),
            DOCKER_TIMEOUT_MS,
          ),
        ),
      ]);

    try {
      const dockerContainers = (await withTimeout(
        si.dockerContainers(),
      )) as Record<string, any>[];

      const runningIds = dockerContainers
        .filter((c) => (c.state || c.State || "") === "running")
        .map((c) => c.id || c.Id)
        .filter(Boolean);

      // Batched single call instead of one exec per container. The API takes a
      // comma-separated ID string (an array is treated as "no containers").
      let statsResults: Array<PromiseSettledResult<unknown>> = [];
      if (runningIds.length > 0) {
        const stats = await withTimeout(
          si.dockerContainerStats(runningIds.join(",")),
        ).catch(() => null);
        if (stats) {
          statsResults = [{ status: "fulfilled", value: stats }] as Array<
            PromiseSettledResult<unknown>
          >;
        }
      }

      const statsMap = new Map<string, Record<string, any>>();
      for (const result of statsResults) {
        if (result.status === "fulfilled" && result.value) {
          const arr = Array.isArray(result.value)
            ? result.value
            : [result.value];
          for (const s of arr) {
            const sid = (s as any).id || "";
            if (sid) statsMap.set(sid, s as any);
          }
        }
      }

      const containers: ContainerStats[] = dockerContainers.map(
        (c: Record<string, any>) => {
          const cid = c.id || c.Id || "";
          const stats = statsMap.get(cid) || {};
          const netIO = c.netIO || stats.netIO || {};
          const blockIO = c.blockIO || stats.blockIO || {};
          return {
            id: cid.slice(0, 12),
            name: (c.name || c.Name || "").replace(/^\//, ""),
            image: c.image || c.Image || "",
            state: c.state || c.State || "unknown",
            status: c.status || c.Status || stats.status || "",
            cpuPercent:
              typeof stats.cpuPercent === "number"
                ? Math.round(stats.cpuPercent * 10) / 10
                : 0,
            memoryUsage:
              parseBytes(stats.memUsage || c.memUsage) ||
              parseBytes(stats.mem_usage) ||
              0,
            memoryLimit:
              parseBytes(stats.memLimit || c.memLimit) ||
              parseBytes(stats.mem_limit) ||
              0,
            memoryPercent:
              typeof stats.memPercent === "number"
                ? Math.round(stats.memPercent * 10) / 10
                : 0,
            networkRx: netIO.rx_bytes || netIO.rx || 0,
            networkTx: netIO.tx_bytes || netIO.tx || 0,
            blockRead: blockIO.read_bytes || blockIO.read || 0,
            blockWrite: blockIO.write_bytes || blockIO.write || 0,
            restartCount:
              typeof c.restartCount === "number" ? c.restartCount : 0,
            ports: Array.isArray(c.ports)
              ? c.ports.map((p: any) => {
                  if (typeof p === "string") return p;
                  const pub = p.PublicPort || p.public_port;
                  const pp = pub ? `${p.IP || p.ip || "0.0.0.0"}:${pub}->` : "";
                  return `${pp}${p.PrivatePort || p.private_port || ""}/${p.Type || p.type || "tcp"}`;
                })
              : [],
            composeProject:
              c.composeProject ||
              c.compose_project ||
              stats.composeProject ||
              undefined,
          };
        },
      );

      return { containers, dockerAvailable: true };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.warn(
        `[docker] Docker collection unavailable (dockerAvailable=false): ${message} — check that the agent user has access to /var/run/docker.sock`,
      );
      return { containers: [], dockerAvailable: false };
    }
  }
}
