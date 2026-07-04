import { exec } from "child_process";
import { promisify } from "util";
import { readdir, readFile } from "fs/promises";
import type { ProcessInfo } from "@server-monitor/shared";

const execAsync = promisify(exec);

interface Pm2Proc {
  name?: string;
  pm_id?: number;
  monit?: { cpu?: number; memory?: number };
  pm2_env?: {
    status?: string;
    pm_uptime?: number;
    restart_time?: number;
  };
}

const STATUS_MAP: Record<string, ProcessInfo["status"]> = {
  online: "online",
  stopping: "stopping",
  stopped: "stopped",
  launching: "online",
  errored: "errored",
  "one-launch-status": "stopped",
};

async function loadPm2List(pm2Home?: string): Promise<Pm2Proc[]> {
  try {
    const env = pm2Home ? { PM2_HOME: pm2Home } : {};
    const { stdout } = await execAsync("pm2 jlist", {
      timeout: 5000,
      encoding: "utf-8",
      env: { ...process.env, ...env } as Record<string, string>,
    });
    return JSON.parse(stdout);
  } catch {
    return [];
  }
}

function toProcessInfo(p: Pm2Proc): ProcessInfo | null {
  if (!p.name && p.pm_id === undefined) return null;
  const now = Date.now();
  return {
    id: `${p.name || "unknown"}-${p.pm_id || 0}`,
    name: p.name || "unknown",
    status: STATUS_MAP[p.pm2_env?.status || ""] || "online",
    cpu: Math.round((p.monit?.cpu || 0) * 10) / 10,
    memory: Math.round(((p.monit?.memory || 0) / (1024 * 1024)) * 10) / 10,
    memoryBytes: p.monit?.memory || 0,
    uptime: p.pm2_env?.pm_uptime
      ? Math.floor((now - p.pm2_env.pm_uptime) / 1000)
      : 0,
    restarts: p.pm2_env?.restart_time || 0,
  };
}

async function findPm2Homes(): Promise<string[]> {
  const homes = ["/root"];
  try {
    const entries = await readdir("/home");
    for (const entry of entries) {
      homes.push(`/home/${entry}`);
    }
  } catch {
    // /home may not exist or be inaccessible
  }
  const result: string[] = [];
  for (const home of homes) {
    const candidate = `${home}/.pm2`;
    try {
      const stat = await readFile(`${candidate}/pm2.log`, { encoding: "utf-8", flag: "r" });
      if (stat !== undefined) result.push(candidate);
    } catch {
      // skip
    }
  }
  return result;
}

export async function collectPm2Processes(): Promise<ProcessInfo[]> {
  const seen = new Set<string>();
  const result: ProcessInfo[] = [];

  // Try the current user's PM2 first. This is also the primary PM2_HOME
  // when called without explicit env — so we pass undefined to use defaults.
  const currentList = await loadPm2List();
  for (const p of currentList) {
    const info = toProcessInfo(p);
    if (info) {
      seen.add(info.id);
      result.push(info);
    }
  }

  // Discover PM2 instances from other users and merge
  const otherHomes = await findPm2Homes();
  for (const home of otherHomes) {
    const list = await loadPm2List(home);
    for (const p of list) {
      const info = toProcessInfo(p);
      if (info && !seen.has(info.id)) {
        seen.add(info.id);
        result.push(info);
      }
    }
  }

  return result;
}
