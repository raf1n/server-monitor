import { beforeEach, expect, it, vi } from "vitest";
import type { ServerStats } from "@/lib/types";

/** Stands in for the connection to the backend. */
const socket = {
  connected: true,
  handlers: {} as Record<string, (data?: unknown) => void>,
  on: (event: string, handler: (data?: unknown) => void) => {
    socket.handlers[event] = handler;
  },
  emit: vi.fn(),
  removeAllListeners: vi.fn(),
  disconnect: vi.fn(),
};
vi.mock("socket.io-client", () => ({ io: () => socket }));

const numbers = { timestamp: 1_000, cpu: 7, memory: 8, disk: 9, networkIn: 10, networkOut: 11 };
const report = (serverId: string) =>
  ({
    serverId,
    ...numbers,
    history: [numbers],
    processes: [],
    ports: [],
  }) as unknown as ServerStats;

async function openDashboard() {
  vi.resetModules();
  vi.stubEnv("VITE_API_URL", "");
  vi.stubEnv("VITE_SOCKET_URL", "");
  const { store } = await import("@/store");
  const { selectServer } = await import("@/features/servers/serversSlice");
  const { connectSocket } = await import("./socketActions");
  const { logoutAction } = await import("@/store/actions");
  store.dispatch(selectServer("a"));
  store.dispatch(connectSocket());
  socket.handlers.connect();
  return { store, selectServer, logoutAction };
}

beforeEach(() => {
  socket.emit.mockClear();
  socket.disconnect.mockClear();
});

it("shows a live report, and adds it to the charts", async () => {
  const { store } = await openDashboard();
  expect(socket.emit).toHaveBeenCalledWith("subscribe", { serverId: "a" });
  socket.handlers.stats(report("a"));
  const { stats, socket: connection } = store.getState();
  expect(connection.connection).toBe("connected");
  expect(stats.stats?.cpu).toBe(7);
  expect(stats.chartHistory).toEqual([numbers]);
});

it("ignores reports and alerts of a server that is not selected", async () => {
  const { store } = await openDashboard();
  socket.handlers.stats(report("b"));
  socket.handlers.alert({ id: "1", serverId: "b", timestamp: 1 });
  expect(store.getState().stats.stats).toBeNull();
  expect(store.getState().stats.chartHistory).toEqual([]);
  expect(store.getState().alerts.alerts).toEqual([]);
});

it("follows the server that is selected", async () => {
  const { store, selectServer } = await openDashboard();
  store.dispatch(selectServer("b"));
  expect(socket.emit).toHaveBeenCalledWith("unsubscribe", { serverId: "a" });
  expect(socket.emit).toHaveBeenLastCalledWith("subscribe", { serverId: "b" });
});

it("shows a live alert", async () => {
  const { store } = await openDashboard();
  socket.handlers.alert({ id: "1", serverId: "a", title: "High CPU", timestamp: "2026-01-01" });
  const [alert] = store.getState().alerts.alerts;
  expect(alert).toMatchObject({ title: "High CPU", timestamp: Date.parse("2026-01-01") });
});

it("says when the connection is lost, and closes it on logout", async () => {
  const { store, logoutAction } = await openDashboard();
  socket.handlers.disconnect();
  expect(store.getState().socket.connection).toBe("disconnected");
  store.dispatch(logoutAction());
  expect(socket.disconnect).toHaveBeenCalled();
});
