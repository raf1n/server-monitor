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
  pm2Status: "ok",
  dockerStatus: "ok",
  processes: [
    { id: "1", name: "shop-app", status: "online", source: "pm2", restarts: 3 },
    { id: "2", name: "postgres-main", status: "online", source: "system", sortBy: "cpu" },
    { id: "3", name: "broken-app", status: "errored", source: "pm2" },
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

let open: (Page: ComponentType, shown?: ServerStats) => string;

beforeAll(async () => {
  vi.stubEnv("VITE_API_URL", "");
  vi.stubEnv("VITE_SOCKET_URL", "");
  const { store } = await import("@/store");
  const { setStats } = await import("@/features/stats/statsSlice");
  const { setConnection } = await import("@/features/socket/socketSlice");
  const { selectServer } = await import("@/features/servers/serversSlice");
  store.dispatch(selectServer("a"));
  store.dispatch(setConnection("connected"));
  open = (Page, shown = stats) => {
    store.dispatch(setStats(shown));
    return renderToString(
      <Provider store={store}>
        <MemoryRouter>
          <Page />
        </MemoryRouter>
      </Provider>,
    );
  };
});

it("shows the numbers of the server on the home page", async () => {
  const { DashboardHome } = await import("@/pages/dashboard-home");
  const html = open(DashboardHome);
  for (const value of ["12.3", "45.6", "78.9", "214"]) expect(html).toContain(value);
});

it("sums up PM2 apps and ports on the home page, with links to their pages", async () => {
  const { DashboardHome } = await import("@/pages/dashboard-home");
  const html = open(DashboardHome).replaceAll("<!-- -->", "");
  for (const text of ["1 of 2 online", "broken-app is errored", "1 open", "5432"])
    expect(html).toContain(text);
  expect(html).not.toContain("postgres-main");
  expect(html).toContain('href="/pm2"');
  expect(html).toContain('href="/ports"');
});

it("does not call PM2 empty when the agent could not read it", async () => {
  const { DashboardHome } = await import("@/pages/dashboard-home");
  const html = open(DashboardHome, { ...stats, processes: [], pm2Status: "no_permission" });
  expect(html).toContain("The agent could not read PM2");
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

it("does not keep loading when there are no servers", async () => {
  const { store } = await import("@/store");
  const { setConnection } = await import("@/features/socket/socketSlice");
  const { serversApi } = await import("@/features/servers/serversApi");
  const { selectStatsLoading } = await import("@/features/stats/statsSelectors");
  store.dispatch(setConnection("connecting"));
  expect(selectStatsLoading(store.getState())).toBe(true);
  await store.dispatch(serversApi.util.upsertQueryData("getServers", undefined, []));
  expect(selectStatsLoading(store.getState())).toBe(false);
});
