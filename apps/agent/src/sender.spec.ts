import { mkdtempSync } from "fs";
import http from "http";
import type { AddressInfo } from "net";
import os from "os";
import path from "path";
import { afterEach, expect, it, vi } from "vitest";
import type { ServerStats } from "@server-monitor/shared";

vi.stubEnv("BUFFER_FILE", path.join(mkdtempSync(path.join(os.tmpdir(), "agent-")), "buffer.json"));
vi.spyOn(console, "warn").mockImplementation(() => undefined);

let server: http.Server;
afterEach(() => void server.close());

const report = (cpu: number) => ({ serverId: "s1", cpu }) as ServerStats;

it("drops a report the backend refuses, and still sends the ones behind it", async () => {
  const received: number[] = [];
  let down = true;
  server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      const { cpu } = JSON.parse(body);
      res.statusCode = down ? 503 : cpu === 1 ? 413 : 202;
      if (res.statusCode === 202) received.push(cpu);
      res.end("{}");
    });
  });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const { port } = server.address() as AddressInfo;
  const { Sender } = await import("./sender");
  const sender = new Sender(`http://localhost:${port}`, "key", 1, 1);

  await expect(sender.send(report(1))).rejects.toThrow("503");
  await expect(sender.send(report(2))).rejects.toThrow("503");
  down = false;
  await sender.flushBuffer();

  expect(received).toEqual([2]);
});
