import { expect, it } from "vitest";
import { collectPm2, parsePm2Daemons, toProcessInfo } from "./pm2-collector";

it("finds the PM2 daemons of all users", () => {
  const ps = [
    "    1 root     /sbin/init",
    "  812 deploy   PM2 v5.4.3: God Daemon (/home/deploy/.pm2)",
    " 9001 root     PM2 v6.0.8: God Daemon (/root/.pm2)          ",
    " 9002 deploy   node /srv/app/PM2/index.js",
  ].join("\n");

  expect(parsePm2Daemons(ps)).toEqual([
    { pid: "812", user: "deploy", home: "/home/deploy/.pm2" },
    { pid: "9001", user: "root", home: "/root/.pm2" },
  ]);
});

it("never shows a crashed or unknown state as online", () => {
  const state = (status: string) => toProcessInfo({ name: "a", pm2_env: { status } }, "", 1).status;
  expect(state("online")).toBe("online");
  expect(state("waiting restart")).toBe("errored");
  expect(state("something new")).toBe("stopped");
});

it("does not count uptime for a stopped app, and gives memory as a percentage", () => {
  const app = toProcessInfo(
    { name: "a", monit: { memory: 50 }, pm2_env: { status: "stopped", pm_uptime: 1 } },
    "",
    1000,
  );
  expect(app).toMatchObject({ uptime: 0, memory: 5, memoryBytes: 50 });
});

it("reports PM2 as not running when there is no daemon", async () => {
  expect(await collectPm2(1, new Map([["/nonexistent", ""]]))).toEqual({
    processes: [],
    status: "not_running",
  });
});
