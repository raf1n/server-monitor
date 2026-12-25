import { execFile } from "child_process";
import { promisify } from "util";
import os from "os";
import si from "systeminformation";
import type { ProcessInfo } from "@server-monitor/shared";

const execFileAsync = promisify(execFile);

const TOP_COUNT = 10;
const PS_RE = /^\s*(\d+)\s+([\d.]+)\s+(\d+)\s+(.*)$/;

interface PsEntry {
  pid: number;
  name: string;
  /** Percent of the whole machine, so 100 means every core is busy. */
  cpu: number;
  rssKb: number;
}

export interface SystemProcesses {
  list: ProcessInfo[];
  total: number;
  names: Map<number, string>;
}

export function parsePsOutput(stdout: string, cpuCores: number): PsEntry[] {
  return stdout.split("\n").flatMap((line) => {
    const match = line.match(PS_RE);
    if (!match) return [];
    return [
      {
        pid: Number(match[1]),
        cpu: Number(match[2]) / cpuCores,
        rssKb: Number(match[3]),
        name: match[4].trim().split("/").pop() || "unknown",
      },
    ];
  });
}

export async function collectSystemProcesses(): Promise<SystemProcesses> {
  const { stdout } = await execFileAsync("ps", ["-eo", "pid,%cpu,rss,comm"], {
    timeout: 5000,
    maxBuffer: 16 * 1024 * 1024,
  });
  let entries = parsePsOutput(stdout, os.cpus().length);

  // On Linux `ps` gives the average since the process started, not the current value.
  if (os.platform() === "linux") {
    const { list } = await si.processes();
    // Already a share of the whole machine.
    const current = new Map(list.map((p) => [p.pid, p.cpu]));
    entries = entries.map((e) => ({ ...e, cpu: current.get(e.pid) ?? 0 }));
  }

  const top = (by: "cpu" | "rssKb") => [...entries].sort((a, b) => b[by] - a[by]).slice(0, TOP_COUNT);
  const byPid = new Map<number, ProcessInfo>();
  for (const e of top("rssKb")) byPid.set(e.pid, toProcessInfo(e, "memory"));
  for (const e of top("cpu")) byPid.set(e.pid, toProcessInfo(e, "cpu"));

  return {
    list: [...byPid.values()],
    total: entries.length,
    names: new Map(entries.map((e) => [e.pid, e.name])),
  };
}

function toProcessInfo(e: PsEntry, sortBy: "cpu" | "memory"): ProcessInfo {
  const memoryBytes = e.rssKb * 1024;
  return {
    id: `sys-${e.pid}-${sortBy}`,
    name: e.name,
    status: "online",
    cpu: Math.round(e.cpu * 10) / 10,
    memory: Math.round((memoryBytes / os.totalmem()) * 1000) / 10,
    memoryBytes,
    uptime: 0,
    restarts: 0,
    pid: e.pid,
    source: "system",
    sortBy,
  };
}
