import si from "systeminformation";
import os from "os";
import type { DiskMount, ServerStats } from "@server-monitor/shared";
import { collectDocker } from "./docker-collector";
import { collectPm2 } from "./pm2-collector";
import { collectSystemProcesses } from "./system-collector";
import { steady } from "./steady";
import { version as agentVersion } from "../package.json";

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

const round = (n: number) => Math.round(n * 10) / 10;

type Disk = Pick<si.Systeminformation.FsSizeData, "type" | "mount" | "size" | "used" | "use">;

/** Disk usage is that of the fullest disk: an average would hide one that is full. */
export function summarizeDisks(all: Disk[]) {
  const disks = all.filter((d) => PHYSICAL_FS_TYPES.has(d.type.toLowerCase()) && d.size > 0);
  const fullest = disks.reduce<Disk | null>((a, b) => (a && a.use >= b.use ? a : b), null);
  const mounts: DiskMount[] = disks.map((d) => ({
    mount: d.mount,
    used: Math.round(d.use),
    total: d.size,
  }));
  return {
    disk: round(fullest?.use ?? 0),
    diskUsed: fullest?.used ?? 0,
    diskTotal: fullest?.size ?? 0,
    mounts,
  };
}

export class Collector {
  private readonly hostname = os.hostname();
  private readonly readCpu = steady("cpu", async () => (await si.currentLoad()).currentLoad, 0);
  private readonly readMemory = steady("memory", () => si.mem(), null);
  private readonly readDisks = steady("disk", () => si.fsSize(), []);
  private readonly readNetwork = steady("network", () => si.networkStats(), []);
  private readonly readConnections = steady("ports", () => si.networkConnections(), []);
  private readonly readProcesses = steady("processes", collectSystemProcesses, {
    list: [],
    total: 0,
    names: new Map(),
  });

  constructor(private readonly intervalMs: number) {}

  async collect(serverId: string): Promise<ServerStats> {
    const [cpu, mem, fs, net, connections, system, pm2, docker] = await Promise.all([
      this.readCpu(),
      this.readMemory(),
      this.readDisks(),
      this.readNetwork(),
      this.readConnections(),
      this.readProcesses(),
      collectPm2(os.totalmem()),
      collectDocker(),
    ]);

    const memoryTotal = mem?.total ?? os.totalmem();
    const memoryUsed = memoryTotal - (mem?.available ?? os.freemem());
    const disks = summarizeDisks(fs);
    const kbPerSecond = (key: "rx_sec" | "tx_sec") =>
      Math.round(net.reduce((sum, n) => sum + (n[key] || 0), 0) / 1024);

    const point = {
      timestamp: Date.now(),
      cpu: round(cpu),
      memory: round((memoryUsed / memoryTotal) * 100),
      disk: disks.disk,
      networkIn: kbPerSecond("rx_sec"),
      networkOut: kbPerSecond("tx_sec"),
    };

    return {
      serverId,
      intervalMs: this.intervalMs,
      host: this.hostname,
      name: this.hostname,
      version: agentVersion,
      ...point,
      ...disks,
      memoryUsed,
      memoryTotal,
      activeProcesses: system.total,
      loadAvg: os.loadavg() as [number, number, number],
      uptime: Math.floor(os.uptime()),
      processes: [...system.list, ...pm2.processes],
      pm2Status: pm2.status,
      containers: docker.containers,
      dockerStatus: docker.status,
      ports: connections
        .filter((c) => c.state === "LISTEN" && Number(c.localPort) > 0)
        .map((c) => ({
          localPort: Number(c.localPort),
          localAddress: c.localAddress || "0.0.0.0",
          protocol: c.protocol || "tcp",
          state: c.state,
          pid: c.pid || null,
          process: c.process || system.names.get(c.pid) || "",
        }))
        .sort((a, b) => a.localPort - b.localPort),
      // The dashboard adds this point to its chart.
      history: [point],
      alerts: [],
    };
  }
}
