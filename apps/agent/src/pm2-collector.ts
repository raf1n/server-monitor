import { execFile } from "child_process";
import { readFile } from "fs/promises";
import net from "net";
import os from "os";
import path from "path";
import { promisify } from "util";
import type { ProcessInfo, SourceStatus } from "@server-monitor/shared";
import { statusFromError } from "./source-status";

const execFileAsync = promisify(execFile);
const TIMEOUT_MS = 3000;

export interface Pm2Proc {
  name?: string;
  pm_id?: number;
  pid?: number;
  monit?: { cpu?: number; memory?: number };
  pm2_env?: {
    status?: string;
    pm_uptime?: number;
    restart_time?: number;
    pm_out_log_path?: string;
    pm_err_log_path?: string;
  };
}

const STATUS_MAP: Record<string, ProcessInfo["status"]> = {
  online: "online",
  launching: "online",
  stopping: "stopping",
  stopped: "stopped",
  errored: "errored",
  // Crashed, and PM2 is waiting before it tries again.
  "waiting restart": "errored",
};

/**
 * Asks a running PM2 daemon for its process list over its own socket, as `pm2 jlist` does.
 * It needs no `pm2` command, and unlike that command never starts a daemon by accident.
 *
 * Messages are: one byte (version 1 << 4 | number of parts), then each part as a
 * 4-byte length and its bytes. Parts start with `j:` for JSON or `s:` for text.
 */
export function readPm2Daemon(socketPath: string): Promise<Pm2Proc[]> {
  return new Promise((resolve, reject) => {
    const socket = net.connect(socketPath);
    const finish = (err: Error | null, list: Pm2Proc[] = []) => {
      clearTimeout(timer);
      socket.destroy();
      if (err) reject(err);
      else resolve(list);
    };
    const timer = setTimeout(() => finish(new Error("PM2 did not answer")), TIMEOUT_MS);

    let received = Buffer.alloc(0);
    socket.on("connect", () => {
      const parts = ['j:{"type":"call","method":"getMonitorData","args":[{}]}', "s:agent:0"];
      const frames = parts.map((part) => {
        const length = Buffer.alloc(4);
        length.writeUInt32BE(Buffer.byteLength(part));
        return Buffer.concat([length, Buffer.from(part)]);
      });
      socket.write(Buffer.concat([Buffer.from([(1 << 4) | parts.length]), ...frames]));
    });
    socket.on("data", (chunk) => {
      received = Buffer.concat([received, chunk]);
      // The first part of the answer holds everything needed.
      if (received.length < 5) return;
      const end = 5 + received.readUInt32BE(1);
      if (received.length < end) return;
      try {
        const reply = JSON.parse(received.subarray(7, end).toString());
        if (reply.error) finish(new Error(String(reply.error)));
        else finish(null, reply.args[0]);
      } catch (err) {
        finish(err as Error);
      }
    });
    socket.on("error", finish);
    socket.on("close", () => finish(new Error("PM2 closed the connection")));
  });
}

/** Finds running PM2 daemons in `ps` output. Their title holds their data directory. */
export function parsePm2Daemons(psOutput: string): { pid: string; user: string; home: string }[] {
  const daemons = [];
  for (const line of psOutput.split("\n")) {
    const match = line.match(/^\s*(\d+)\s+(\S+)\s+PM2 v\S+: God Daemon \((.+?)\)?\s*$/);
    if (match) daemons.push({ pid: match[1], user: match[2], home: match[3] });
  }
  return daemons;
}

async function isInContainer(pid: string): Promise<boolean> {
  const cgroup = await readFile(`/proc/${pid}/cgroup`, "utf8").catch(() => "");
  return /docker|containerd|kubepods|libpod/.test(cgroup);
}

/** PM2 data directories on this machine: our own, then those of other users. */
export async function findPm2Homes(): Promise<Map<string, string>> {
  const homes = new Map([[process.env.PM2_HOME || path.join(os.homedir(), ".pm2"), ""]]);
  try {
    const { stdout } = await execFileAsync("ps", ["-eo", "pid=,user=,args="], {
      timeout: TIMEOUT_MS,
      maxBuffer: 16 * 1024 * 1024,
    });
    for (const { pid, user, home } of parsePm2Daemons(stdout)) {
      if (!homes.has(home) && !(await isInContainer(pid))) homes.set(home, user);
    }
  } catch (err) {
    console.warn(`[pm2] could not look for other users' PM2: ${(err as Error).message}`);
  }
  return homes;
}

export function toProcessInfo(p: Pm2Proc, owner: string, memTotal: number): ProcessInfo {
  const status = STATUS_MAP[p.pm2_env?.status ?? ""] ?? "stopped";
  const memoryBytes = p.monit?.memory ?? 0;
  const startedAt = p.pm2_env?.pm_uptime;
  return {
    id: `pm2-${owner && `${owner}-`}${p.name}-${p.pm_id ?? 0}`,
    name: p.name ?? "unknown",
    status,
    cpu: Math.round((p.monit?.cpu ?? 0) * 10) / 10,
    memory: memTotal > 0 ? Math.round((memoryBytes / memTotal) * 1000) / 10 : 0,
    memoryBytes,
    uptime: status === "online" && startedAt ? Math.floor((Date.now() - startedAt) / 1000) : 0,
    restarts: p.pm2_env?.restart_time ?? 0,
    pid: p.pid || undefined,
    source: "pm2",
  };
}

/** `no_permission` can come with processes: ours are listed, another user's are hidden. */
export async function collectPm2(
  memTotal: number,
  homes?: Map<string, string>,
): Promise<{ processes: ProcessInfo[]; status: SourceStatus }> {
  const processes: ProcessInfo[] = [];
  const found = new Set<SourceStatus>();
  await Promise.all(
    [...(homes ?? (await findPm2Homes()))].map(async ([home, owner]) => {
      try {
        const list = await readPm2Daemon(path.join(home, "rpc.sock"));
        processes.push(...list.map((p) => toProcessInfo(p, owner, memTotal)));
        found.add("ok");
      } catch (err) {
        found.add(statusFromError(err));
      }
    }),
  );
  const order: SourceStatus[] = ["no_permission", "error", "ok"];
  return {
    processes,
    status: order.find((s) => found.has(s)) ?? "not_running",
  };
}
