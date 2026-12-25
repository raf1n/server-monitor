import { expect, it } from "vitest";
import { selectServer } from "@/features/servers/serversSlice";
import type { ServerStats } from "@/lib/types";
import reducer from "./statsSlice";

const state = { stats: { serverId: "a", cpu: 9 } as ServerStats, chartHistory: [] };

it("clears the numbers when another server is selected, and keeps them otherwise", () => {
  expect(reducer(state, selectServer("b")).stats).toBeNull();
  expect(reducer(state, selectServer("a")).stats).toEqual(state.stats);
});
