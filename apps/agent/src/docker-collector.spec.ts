import { mkdtempSync, rmSync } from "fs";
import http from "http";
import os from "os";
import path from "path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { collectDocker } from "./docker-collector";

const running = { Id: "a".repeat(64), Names: ["/web"], Image: "nginx", State: "running", Status: "Up 2 hours" };
const stopped = { Id: "b".repeat(64), Names: ["/job"], Image: "job", State: "exited", Status: "Exited (1) 1 minute ago" };
const usage = {
  cpu_stats: { cpu_usage: { total_usage: 300 }, system_cpu_usage: 2000, online_cpus: 2 },
  precpu_stats: { cpu_usage: { total_usage: 200 }, system_cpu_usage: 1000 },
  memory_stats: { usage: 600, limit: 1000, stats: { inactive_file: 100 } },
  networks: { eth0: { rx_bytes: 5, tx_bytes: 6 }, eth1: { rx_bytes: 1, tx_bytes: 1 } },
  blkio_stats: { io_service_bytes_recursive: [{ op: "read", value: 7 }, { op: "Write", value: 8 }] },
};

let dir: string;
let server: http.Server | undefined;

beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "docker-"));
});
afterEach(() => {
  server?.close();
  server = undefined;
  rmSync(dir, { recursive: true });
});

async function fakeDocker(answer: (url: string) => unknown): Promise<string> {
  const socket = path.join(dir, "docker.sock");
  server = http.createServer((req, res) => {
    const body = answer(req.url ?? "");
    res.statusCode = body === undefined ? 500 : 200;
    res.end(JSON.stringify(body ?? { message: "broken" }));
  });
  await new Promise<void>((resolve) => server?.listen(socket, resolve));
  return socket;
}

it("lists stopped containers too, with network and disk traffic", async () => {
  const socket = await fakeDocker((url) => {
    if (url === "/containers/json?all=1") return [running, stopped];
    if (url.includes("/stats")) return usage;
    return { RestartCount: 4 };
  });

  const { containers, status } = await collectDocker([socket]);

  expect(status).toBe("ok");
  expect(containers).toHaveLength(2);
  expect(containers[0]).toMatchObject({
    name: "web",
    cpuPercent: 20,
    memoryUsage: 500,
    memoryPercent: 50,
    networkRx: 6,
    networkTx: 7,
    blockRead: 7,
    blockWrite: 8,
    restartCount: 4,
  });
  expect(containers[1]).toMatchObject({ name: "job", state: "exited" });
});

it("keeps the other containers and the last known usage when one stops answering", async () => {
  const other = { ...running, Id: "c".repeat(64), Names: ["/api"] };
  let broken = false;
  const socket = await fakeDocker((url) => {
    if (url === "/containers/json?all=1") return [running, other];
    if (broken && url.includes(running.Id)) return undefined;
    return url.includes("/stats") ? usage : { RestartCount: 0 };
  });

  await collectDocker([socket]);
  broken = true;
  const { containers, status } = await collectDocker([socket]);

  expect(status).toBe("ok");
  expect(containers.map((c) => c.cpuPercent)).toEqual([20, 20]);
});

it("tells apart Docker that is off and Docker that is broken", async () => {
  expect((await collectDocker([path.join(dir, "none.sock")])).status).toBe("not_running");
  const socket = await fakeDocker(() => undefined);
  expect((await collectDocker([socket])).status).toBe("error");
});
