import { mkdtempSync, rmSync, writeFileSync } from "fs";
import http from "http";
import net from "net";
import os from "os";
import path from "path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { readLog, splitDockerLog } from "./log-reader";

vi.spyOn(console, "warn").mockImplementation(() => undefined);

let dir: string;
let server: net.Server | undefined;
beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "logs-"));
});
afterEach(() => {
  server?.close();
  server = undefined;
  rmSync(dir, { recursive: true });
});

const frame = (type: number, text: string) => {
  const head = Buffer.alloc(8);
  head[0] = type;
  head.writeUInt32BE(Buffer.byteLength(text), 4);
  return Buffer.concat([head, Buffer.from(text)]);
};

/** Answers like a PM2 daemon whose only app writes to the given files. */
async function fakePm2(out: string, err = "/dev/null"): Promise<Map<string, string>> {
  const list = [
    {
      name: "shop",
      pm_id: 0,
      pm2_env: { pm_out_log_path: out, pm_err_log_path: err },
    },
  ];
  server = net.createServer((socket) => {
    socket.on("error", () => undefined);
    socket.once("data", () => {
      const body = Buffer.from(`j:${JSON.stringify({ args: [list] })}`);
      const head = Buffer.alloc(5);
      head[0] = 0x11;
      head.writeUInt32BE(body.length, 1);
      socket.write(Buffer.concat([head, body]));
    });
  });
  await new Promise<void>((resolve) => server?.listen(path.join(dir, "rpc.sock"), resolve));
  return new Map([[dir, ""]]);
}

it("joins Docker lines that arrive in pieces, per stream", () => {
  const log = Buffer.concat([frame(1, "he"), frame(2, "bad\n"), frame(1, "llo\nend")]);
  expect(splitDockerLog(log)).toEqual([
    { stream: "err", text: "bad" },
    { stream: "out", text: "hello" },
    { stream: "out", text: "end" },
  ]);
  expect(splitDockerLog(log.subarray(0, 12))).toHaveLength(1);
});

it("reads the log of a listed container, and of no other", async () => {
  const Id = "a".repeat(64);
  const urls: string[] = [];
  const socket = path.join(dir, "docker.sock");
  server = http.createServer((req, res) => {
    urls.push(req.url ?? "");
    if (req.url === "/containers/json?all=1") res.end(JSON.stringify([{ Id }]));
    else if (req.url === `/containers/${Id}/json`) res.end('{"Config":{"Tty":false}}');
    else res.end(frame(1, "\u001b[32mready\u001b[0m password=hunter2\n"));
  });
  await new Promise<void>((resolve) => server?.listen(socket, resolve));
  const sockets = [path.join(dir, "missing.sock"), socket];

  expect(await readLog({ source: "docker", id: "a".repeat(12) }, { sockets })).toMatchObject({
    status: "ok",
    lines: [{ stream: "out", text: "ready password=***" }],
  });
  urls.length = 0;
  const other = await readLog({ source: "docker", id: "../../images/json" }, { sockets });
  expect(other.status).toBe("not_found");
  expect(urls).toEqual(["/containers/json?all=1"]);
});

it("reads the last lines of a PM2 app", async () => {
  const out = path.join(dir, "out.log");
  const err = path.join(dir, "err.log");
  writeFileSync(out, Array.from({ length: 500 }, (_, i) => `line ${i}\n`).join(""));
  writeFileSync(err, "oops\n");
  const homes = await fakePm2(out, err);

  const { status, lines } = await readLog({ source: "pm2", id: "pm2-shop-0" }, { homes });
  expect(status).toBe("ok");
  expect(lines).toHaveLength(201);
  expect(lines[199]).toEqual({ stream: "out", text: "line 499" });
  expect(lines[200]).toEqual({ stream: "err", text: "oops" });
  expect((await readLog({ source: "pm2", id: out }, { homes })).status).toBe("not_found");
});

it("keeps an answer with very long lines small enough to send", async () => {
  const out = path.join(dir, "out.log");
  writeFileSync(out, `${"€".repeat(5000)}\n`.repeat(300));
  const reply = await readLog({ source: "pm2", id: "pm2-shop-0" }, { homes: await fakePm2(out) });
  expect(reply.lines.length).toBeGreaterThan(10);
  expect(Buffer.byteLength(JSON.stringify(reply))).toBeLessThan(500_000);
});

it.skipIf(process.getuid?.() === 0)(
  "refuses a log path that leads to another user's file",
  async () => {
    const homes = await fakePm2("/etc/hosts");
    expect(await readLog({ source: "pm2", id: "pm2-shop-0" }, { homes })).toMatchObject({
      status: "error",
      lines: [],
    });
  },
);
