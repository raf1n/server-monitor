import { expect, it } from "vitest";
import type { ProcessInfo } from "@/lib/types";
import { byUrgency } from "./process-format";

const app = (name: string, status: ProcessInfo["status"], restarts = 0) =>
  ({ id: name, name, status, restarts }) as ProcessInfo;

it("puts apps that need attention first", () => {
  const apps = [
    app("b", "online"),
    app("a", "online"),
    app("flaky", "online", 9),
    app("off", "stopped", 50),
    app("broken", "errored"),
  ];
  expect(apps.sort(byUrgency).map((p) => p.name)).toEqual(["broken", "off", "flaky", "a", "b"]);
});
