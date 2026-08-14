import { spawn } from "child_process";
import { access, readdir, stat } from "fs/promises";
import { constants } from "fs";
import type { ProcessInfo } from "@server-monitor/shared";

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

const PM2_TIMEOUT_MS = 5000;

function resolvePm2Binary(): Promise<string | null> {
  const candidates = [
    ...(process.env.PATH ? process.env.PATH.split(":") : []),
    "/usr/local/bin",
    "/usr/bin",
    "/bin",
    "/root/.nvm/versions/node",
    "/opt/nvm/versions/node",
    "/home/linuxbrew/.linuxbrew/bin",
  ];

  const expanded: string[] = [];
  for (const dir of candidates) {
    if (dir.endsWith("/versions/node")) {
      expanded.push(`${dir}/*/bin`);
    } else {
      expanded.push(
        `${dir}/pm2`,
        `${dir}/pm2.js`,
        `${dir}/node_modules/pm2/bin/pm2`,
      );
    }
  }
  return findFirstExecutable(expanded);
}

async function findFirstExecutable(paths: string[]): Promise<string | null> {
  for (const candidate of paths) {
    if (candidate.includes("*")) {
      const base = candidate.slice(0, candidate.indexOf("*"));
      try {
        const entries = await readdir(base);
        entries.sort().reverse();
        for (const entry of entries) {
          const full = candidate.replace("*", entry);
          if (await isExecutable(full)) return full;
        }
      } catch {
        // dir doesn't exist
      }
      continue;
    }
    if (await isExecutable(candidate)) return candidate;
  }
  return null;
}

async function isExecutable(p: string): Promise<boolean> {
  try {
    await access(p, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function runPm2Jlist(pm2Bin: string, pm2Home?: string): Promise<Pm2Proc[]> {
  return new Promise((resolve) => {
    const env = {
      ...process.env,
      ...(pm2Home ? { PM2_HOME: pm2Home } : {}),
    } as Record<string, string>;
    const child = spawn(pm2Bin, ["jlist"], {
      env,
      timeout: PM2_TIMEOUT_MS,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    child.on("error", (err) => {
      console.warn(`[pm2] Failed to spawn pm2 (${pm2Bin}): ${err.message}`);
      resolve([]);
    });
    child.on("close", (code, signal) => {
      if (signal) {
        console.warn(`[pm2] pm2 jlist timed out after ${PM2_TIMEOUT_MS}ms`);
        resolve([]);
        return;
      }
      if (code !== 0) {
        const isEacces = /EACCES|permission denied/i.test(stderr);
        if (isEacces) {
          console.warn(
            `[pm2] Permission denied running pm2 jlist for PM2_HOME=${pm2Home || "default"} — add the agent user to the pm2 group or run the agent as the owning user`,
          );
        } else {
          console.warn(
            `[pm2] pm2 jlist exited with code ${code} for PM2_HOME=${pm2Home || "default"}: ${stderr.trim() || "no stderr"}`,
          );
        }
        resolve([]);
        return;
      }
      try {
        resolve(JSON.parse(stdout));
      } catch {
        console.warn(
          `[pm2] Non-JSON output from pm2 jlist: ${stdout.slice(0, 200)}`,
        );
        resolve([]);
      }
    });
  });
}

async function loadPm2List(
  pm2Bin: string,
  pm2Home?: string,
): Promise<Pm2Proc[]> {
  return runPm2Jlist(pm2Bin, pm2Home);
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
      ? Math.floor((Date.now() - p.pm2_env.pm_uptime) / 1000)
      : 0,
    restarts: p.pm2_env?.restart_time || 0,
  };
}

// Detect PM2 homes by stat'ing the ~/.pm2 directory (the daemon's data dir),
// not by reading pm2.log which may be missing/unreadable for other users.
async function findPm2Homes(): Promise<string[]> {
  const homes = ["/root"];
  try {
    const entries = await readdir("/home");
    for (const entry of entries) homes.push(`/home/${entry}`);
  } catch {
    // /home may not exist or be inaccessible
  }
  const result: string[] = [];
  for (const home of homes) {
    const candidate = `${home}/.pm2`;
    try {
      const s = await stat(candidate);
      if (s.isDirectory()) result.push(candidate);
    } catch {
      // no ~/.pm2 for this user
    }
  }
  return result;
}

export async function collectPm2Processes(): Promise<ProcessInfo[]> {
  const seen = new Set<string>();
  const result: ProcessInfo[] = [];

  const pm2Bin = await resolvePm2Binary();
  if (!pm2Bin) {
    console.warn(
      "[pm2] pm2 binary not found in PATH or common locations — PM2 monitoring disabled. Install pm2 (npm i -g pm2) or add it to the agent PATH.",
    );
    return result;
  }

  // Try the current user's PM2 first (default PM2_HOME).
  const currentList = await loadPm2List(pm2Bin);
  for (const p of currentList) {
    const info = toProcessInfo(p);
    if (info) {
      seen.add(info.id);
      result.push(info);
    }
  }

  // Discover PM2 instances from other users and merge.
  const otherHomes = await findPm2Homes();
  for (const home of otherHomes) {
    const list = await loadPm2List(pm2Bin, home);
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
