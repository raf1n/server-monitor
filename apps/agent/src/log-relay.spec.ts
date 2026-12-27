import { expect, it, vi } from "vitest";
import type { LogReply, LogRequest } from "@server-monitor/shared";
import { LogRelay } from "./log-relay";
import { parseLogRequests } from "./sender";

const app: LogRequest = { source: "pm2", id: "pm2-shop-0" };

it("reads nothing unless it was allowed on this server", async () => {
  const read = vi.fn();
  const send = vi.fn<(reply: LogReply) => Promise<LogRequest[]>>(async () => [app]);
  await new LogRelay(send, false, read, 0).serve([app]);
  expect(read).not.toHaveBeenCalled();
  expect(send.mock.calls).toEqual([[{ ...app, status: "not_allowed", lines: [] }]]);
});

it("keeps sending until nobody looks", async () => {
  const reply: LogReply = { ...app, status: "ok", lines: [] };
  const send = vi.fn(async () => [] as LogRequest[]).mockResolvedValueOnce([app]);
  await new LogRelay(send, true, async () => reply, 0).serve([app]);
  expect(send).toHaveBeenCalledTimes(2);
});

it("ignores anything in the dashboard's answer that is not a log request", () => {
  expect(parseLogRequests("rm -rf /")).toEqual([]);
  expect(
    parseLogRequests([
      null,
      { source: "file", id: "/etc/shadow" },
      { source: "pm2", id: 1 },
      { ...app, cmd: "x" },
    ]),
  ).toEqual([app]);
  expect(parseLogRequests(Array(50).fill(app))).toHaveLength(5);
});
