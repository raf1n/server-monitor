import { expect, it } from "vitest";
import { summarizeDisks } from "./collector";

it("reports the fullest disk, not the average", () => {
  const summary = summarizeDisks([
    { type: "ext4", mount: "/", size: 1000, used: 100, use: 10 },
    { type: "ext4", mount: "/data", size: 100, used: 93, use: 98 },
    { type: "tmpfs", mount: "/run", size: 10, used: 10, use: 100 },
  ]);

  expect(summary).toMatchObject({ disk: 98, diskUsed: 93, diskTotal: 100 });
  expect(summary.mounts.map((m) => m.mount)).toEqual(["/", "/data"]);
});
