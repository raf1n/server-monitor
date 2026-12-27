import type { ComponentType } from "react";
import { renderToString } from "react-dom/server";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import { beforeAll, expect, it, vi } from "vitest";
import type { ServerStats } from "@/lib/types";

const stats = {
  serverId: "a",
  timestamp: Date.now(),
  cpu: 12.3,
  memory: 45.6,
  disk: 78.9,
  activeProcesses: 214,
  mounts: [],
  history: [],
  alerts: [],
  pm2Status: "ok",
  dockerStatus: "ok",
  processes: [
    { id: "1", name: "shop-app", status: "online", source: "pm2", restarts: 3 },
    { id: "2", name: "postgres-main", status: "online", source: "system", sortBy: "cpu" },
  ].map((p) => ({ cpu: 1, memory: 1, memoryBytes: 1e8, uptime: 60, restarts: 0, ...p })),
  containers: [],
  ports: [
    {
      localPort: 5432,
      localAddress: "127.0.0.1",
      protocol: "tcp",
      state: "LISTEN",
      pid: 1,
      process: "pg",
    },
  ],
} as unknown as ServerStats;

let open: (Page: ComponentType) => string;

beforeAll(async () => {
  vi.stubEnv("VITE_API_URL", "");
  vi.stubEnv("VITE_SOCKET_URL", "");
  const { store } = await import("@/store");
  const { setStats } = await import("@/features/stats/statsSlice");
  const { setConnection } = await import("@/features/socket/socketSlice");
  const { selectServer } = await import("@/features/servers/serversSlice");
  store.dispatch(selectServer("a"));
  store.dispatch(setConnection("connected"));
  store.dispatch(setStats(stats));
  open = (Page) =>
    renderToString(
      <Provider store={store}>
        <MemoryRouter>
          <Page />
        </MemoryRouter>
      </Provider>,
    );
});

it("shows the numbers of the server on the home page", async () => {
  const { DashboardHome } = await import("@/pages/dashboard-home");
  const html = open(DashboardHome);
  for (const value of ["12.3", "45.6", "78.9", "214"]) expect(html).toContain(value);
});

it("lists PM2 apps and system processes on their own pages", async () => {
  const { Pm2Page } = await import("./pm2-page");
  const { ProcessesPage } = await import("./processes-page");
  const pm2 = open(Pm2Page);
  const processes = open(ProcessesPage);
  expect(pm2).toContain("shop-app");
  expect(pm2).not.toContain("postgres-main");
  expect(processes).toContain("postgres-main");
  expect(processes).not.toContain("shop-app");
});

it("lists open ports", async () => {
  const { PortsPage } = await import("./ports-page");
  expect(open(PortsPage)).toContain("5432");
});
