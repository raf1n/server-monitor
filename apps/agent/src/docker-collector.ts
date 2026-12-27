import http from "http";
import type { ContainerStats, SourceStatus } from "@server-monitor/shared";
import { statusFromError } from "./source-status";

const TIMEOUT_MS = 5000;

type Usage = Pick<
  ContainerStats,
  | "cpuPercent"
  | "memoryUsage"
  | "memoryLimit"
  | "memoryPercent"
  | "networkRx"
  | "networkTx"
  | "blockRead"
  | "blockWrite"
>;

const NO_USAGE: Usage = {
  cpuPercent: 0,
  memoryUsage: 0,
  memoryLimit: 0,
  memoryPercent: 0,
  networkRx: 0,
  networkTx: 0,
  blockRead: 0,
  blockWrite: 0,
};

/** Last known usage per container, used when a running container is slow to answer. */
let lastUsage = new Map<string, Usage>();

export function defaultSockets(): string[] {
  const host = process.env.DOCKER_HOST;
  if (host?.startsWith("unix://")) return [host.slice("unix://".length)];
  // The second path is Docker's rootless mode.
  return ["/var/run/docker.sock", `/run/user/${process.getuid?.()}/docker.sock`];
}

/** Reads at most `maxBytes`, and leaves the rest. */
export function getRaw(socketPath: string, path: string, maxBytes = Infinity): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const req = http.get(
      {
        socketPath,
        path,
        agent: false,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        const finish = () => {
          if (res.statusCode === 200) resolve(Buffer.concat(chunks));
          else reject(new Error(`Docker answered ${res.statusCode}`));
        };
        res.on("data", (chunk: Buffer) => {
          chunks.push(chunk);
          size += chunk.length;
          if (size >= maxBytes) {
            finish();
            res.destroy();
          }
        });
        res.on("error", reject);
        res.on("end", finish);
      },
    );
    req.on("error", reject);
  });
}

export async function get(socketPath: string, path: string): Promise<any> {
  return JSON.parse((await getRaw(socketPath, path)).toString());
}

const round = (n: number) => Math.round(n * 10) / 10;

/** Same sums as `docker stats`. */
function toUsage(s: any): Usage {
  const cpuDelta =
    (s.cpu_stats?.cpu_usage?.total_usage ?? 0) - (s.precpu_stats?.cpu_usage?.total_usage ?? 0);
  const systemDelta =
    (s.cpu_stats?.system_cpu_usage ?? 0) - (s.precpu_stats?.system_cpu_usage ?? 0);
  const cpus = s.cpu_stats?.online_cpus || s.cpu_stats?.cpu_usage?.percpu_usage?.length || 1;

  const mem = s.memory_stats ?? {};
  const cache = mem.stats?.inactive_file ?? mem.stats?.total_inactive_file ?? 0;
  const memoryUsage = Math.max(0, (mem.usage ?? 0) - cache);
  const memoryLimit = mem.limit ?? 0;

  const networks: any[] = Object.values(s.networks ?? {});
  const blocks: any[] = s.blkio_stats?.io_service_bytes_recursive ?? [];
  const blockSum = (op: string) =>
    blocks.reduce((sum, b) => (b.op?.toLowerCase() === op ? sum + b.value : sum), 0);

  return {
    cpuPercent: cpuDelta > 0 && systemDelta > 0 ? round((cpuDelta / systemDelta) * cpus * 100) : 0,
    memoryUsage,
    memoryLimit,
    memoryPercent: memoryLimit > 0 ? round((memoryUsage / memoryLimit) * 100) : 0,
    networkRx: networks.reduce((sum, n) => sum + (n.rx_bytes ?? 0), 0),
    networkTx: networks.reduce((sum, n) => sum + (n.tx_bytes ?? 0), 0),
    blockRead: blockSum("read"),
    blockWrite: blockSum("write"),
  };
}

async function readContainer(socketPath: string, c: any): Promise<ContainerStats> {
  // A container can disappear or hang between calls. That must not affect the others.
  const [usage, details] = await Promise.all([
    c.State === "running"
      ? get(socketPath, `/containers/${c.Id}/stats?stream=false`).then(toUsage, () =>
          lastUsage.get(c.Id),
        )
      : undefined,
    get(socketPath, `/containers/${c.Id}/json`).catch(() => null),
  ]);

  return {
    id: c.Id.slice(0, 12),
    name: (c.Names?.[0] ?? "").replace(/^\//, ""),
    image: c.Image ?? "",
    state: c.State ?? "unknown",
    status: c.Status ?? "",
    ...(usage ?? NO_USAGE),
    restartCount: details?.RestartCount ?? 0,
    ports: (c.Ports ?? []).map(
      (p: any) =>
        `${p.PublicPort ? `${p.IP || "0.0.0.0"}:${p.PublicPort}->` : ""}${p.PrivatePort}/${p.Type}`,
    ),
    composeProject: c.Labels?.["com.docker.compose.project"],
  };
}

export async function collectDocker(
  sockets = defaultSockets(),
): Promise<{ containers: ContainerStats[]; status: SourceStatus }> {
  let status: SourceStatus = "not_running";
  for (const socketPath of sockets) {
    try {
      const list: any[] = await get(socketPath, "/containers/json?all=1");
      const containers = await Promise.all(list.map((c) => readContainer(socketPath, c)));
      lastUsage = new Map(
        list.flatMap((c, i) => (c.State === "running" ? [[c.Id, containers[i]]] : [])),
      );
      return { containers, status: "ok" };
    } catch (err) {
      const failure = statusFromError(err);
      if (failure !== "not_running") status = failure;
    }
  }
  return { containers: [], status };
}
