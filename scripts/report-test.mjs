// Follows reports through a running backend: sent by an agent, saved, and shown live.
// It only looks from the outside, so it stays valid when the inside changes.
// Started by smoke-test.sh, which provides BASE, TOKEN and the backend's own settings.
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const from = (app) => createRequire(new URL(`../apps/${app}/package.json`, import.meta.url));
const { io } = from("frontend")("socket.io-client");
const { Client } = from("backend")("pg");

const { BASE, TOKEN, AGENT_API_KEY, DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME } = process.env;
const MINUTE = 60_000;
const cookie = `token=${TOKEN}`;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Tries again until the check passes, because a report may be handled after it is accepted. */
async function eventually(check, ms = 10_000) {
  const end = Date.now() + ms;
  for (;;) {
    try {
      return await check();
    } catch (error) {
      if (Date.now() > end) throw error;
      // Not more often: the backend allows 100 requests a minute for each address.
      await wait(500);
    }
  }
}

const post = (report) =>
  fetch(`${BASE}/ingest`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-api-key": AGENT_API_KEY },
    body: JSON.stringify(report),
  }).then((res) => res.status);

/** Like the agent: anything but "accepted" means that the report is kept and sent again. */
const send = (report) => eventually(async () => assert.equal(await post(report), 202));

const get = (path) =>
  fetch(`${BASE}/api${path}`, { headers: { cookie } }).then((res) => {
    assert.equal(res.status, 200, path);
    return res.text().then((text) => (text ? JSON.parse(text) : null));
  });
const latest = (id) => get(`/servers/${id}/metrics/latest`);

/** What an open dashboard receives for one server. */
async function openDashboard(serverId) {
  const received = { stats: [], alerts: [] };
  const socket = io(BASE, { transports: ["websocket"], extraHeaders: { cookie }, forceNew: true });
  socket.on("stats", (stats) => received.stats.push(stats));
  socket.on("alert", (alert) => received.alerts.push(alert));
  await new Promise((resolve, reject) => {
    socket.on("connect", resolve);
    socket.on("connect_error", reject);
  });
  socket.emit("subscribe", { serverId });
  await wait(200);
  return { received, close: () => socket.close() };
}

// Every field an agent sends, each with its own value so that mixed-up fields are noticed.
const fullReport = (serverId, changes = {}) => {
  const point = {
    timestamp: Date.now(),
    cpu: 11.5,
    memory: 22.5,
    disk: 33.5,
    networkIn: 44,
    networkOut: 55,
  };
  return {
    serverId,
    host: "host-1",
    name: serverId,
    version: "9.8.7",
    intervalMs: MINUTE,
    ...point,
    memoryUsed: 6_000_000_001,
    memoryTotal: 7_000_000_002,
    diskUsed: 8_000_000_003,
    diskTotal: 9_000_000_004,
    activeProcesses: 101,
    loadAvg: [0.1, 0.2, 0.3],
    uptime: 12345,
    mounts: [{ mount: "/", used: 33, total: 9_000_000_004 }],
    processes: [{ id: "pm2-shop-0", name: "shop", status: "online", source: "pm2", restarts: 4 }],
    containers: [{ id: "c1", name: "web", image: "nginx", state: "running", status: "Up 1 hour" }],
    ports: [{ localPort: 8080, localAddress: "0.0.0.0", protocol: "tcp", process: "node" }],
    pm2Status: "ok",
    dockerStatus: "no_permission",
    history: [point],
    alerts: [],
    ...changes,
  };
};

const db = new Client({
  host: DB_HOST || "localhost",
  port: Number(DB_PORT) || 5432,
  user: DB_USER || "postgres",
  password: DB_PASSWORD,
  database: DB_NAME || "server_monitor",
});

const tests = {
  async "every field is saved, and reaches an open dashboard"() {
    const dashboard = await openDashboard("rt-fields");
    const other = await openDashboard("rt-other");
    const sent = fullReport("rt-fields");
    await send(sent);

    const live = await eventually(() => {
      assert.equal(dashboard.received.stats.length, 1);
      return dashboard.received.stats[0];
    });
    // The dashboard adds `history` to its charts, or the same numbers from the report itself.
    const { history: _history, alerts: _alerts, ...expected } = sent;
    assert.deepEqual(
      { ...live, history: undefined, alerts: undefined },
      {
        ...expected,
        history: undefined,
        alerts: undefined,
      },
    );

    const saved = await latest("rt-fields");
    // These belong to the server, or are only sent live.
    for (const key of ["host", "name", "version", "intervalMs", "pm2Status", "dockerStatus"])
      delete expected[key];
    for (const [key, value] of Object.entries(expected)) assert.deepEqual(saved[key], value, key);

    const server = (await get("/servers")).find((s) => s.id === "rt-fields");
    assert.equal(server.host, "host-1");
    assert.equal(server.agentVersion, "9.8.7");
    assert.equal(server.agentIntervalMs, MINUTE);
    assert.equal(other.received.stats.length, 0, "a dashboard got another server's report");
    dashboard.close();
    other.close();
  },

  async "a report that is sent twice is saved once"() {
    const report = fullReport("rt-twice", { cpu: 40 });
    await send(report);
    await eventually(async () => assert.equal((await latest("rt-twice")).cpu, 40));
    await send({ ...report, cpu: 80 });
    await send(fullReport("rt-twice", { cpu: 41, timestamp: report.timestamp + 1000 }));
    await eventually(async () => assert.equal((await latest("rt-twice")).cpu, 41));
    const { rows } = await db.query(
      `SELECT cpu FROM metric_snapshots WHERE "serverId" = 'rt-twice' ORDER BY timestamp`,
    );
    assert.deepEqual(rows, [{ cpu: 40 }, { cpu: 41 }]);
  },

  async "wrong values are refused or replaced"() {
    assert.equal(await post(fullReport("rt-wrong", { cpu: 150 })), 400);
    assert.equal(await post(fullReport("rt-wrong", { cpu: "high" })), 400);
    assert.equal(await post(fullReport(undefined)), 400);

    const inOneYear = Date.now() + 365 * 24 * 60 * MINUTE;
    await send({
      serverId: "rt-wrong",
      timestamp: inOneYear,
      processes: "none",
      ports: null,
      containers: {},
      mounts: 5,
      loadAvg: ["a"],
    });
    const saved = await eventually(async () => {
      const row = await latest("rt-wrong");
      assert.ok(row);
      return row;
    });
    assert.ok(Math.abs(saved.timestamp - Date.now()) < MINUTE, "a time in the future was saved");
    assert.equal(saved.cpu, 0);
    assert.deepEqual(saved.loadAvg, [0, 0, 0]);
    for (const key of ["processes", "ports", "containers", "mounts"])
      assert.deepEqual(saved[key], [], key);
  },

  async "a disabled server is not saved and not shown"() {
    const dashboard = await openDashboard("rt-disabled");
    await send(fullReport("rt-disabled", { cpu: 1 }));
    await eventually(() => assert.equal(dashboard.received.stats.length, 1));
    const res = await fetch(`${BASE}/api/servers/rt-disabled`, {
      method: "PATCH",
      headers: { cookie, "Content-Type": "application/json" },
      body: '{"disabled":true}',
    });
    assert.equal(res.status, 200);

    await send(fullReport("rt-disabled", { cpu: 2 }));
    await wait(1500);
    assert.equal((await latest("rt-disabled")).cpu, 1);
    assert.equal(dashboard.received.stats.length, 1);
    dashboard.close();
  },

  async "high CPU raises one alert, and one when it is over"() {
    const dashboard = await openDashboard("rt-alert");
    const start = Date.now() - 30 * MINUTE;
    // One report per minute: 10 minutes of high CPU, then 6 normal ones.
    for (let i = 0; i < 16; i++) {
      const timestamp = start + i * MINUTE;
      await send(fullReport("rt-alert", { timestamp, cpu: i < 10 ? 99 : 5 }));
    }
    await eventually(() => assert.equal(dashboard.received.stats.length, 16));
    const saved = await get("/alerts?serverId=rt-alert");
    assert.deepEqual(saved.map((a) => a.severity).sort(), ["critical", "info"]);
    assert.deepEqual(
      dashboard.received.alerts.map((a) => a.severity),
      ["critical", "info"],
    );
    dashboard.close();
  },

  async "a container that crashes raises one alert"() {
    const container = fullReport("").containers[0];
    const crashed = { ...container, state: "exited", status: "Exited (1) 2 seconds ago" };
    const now = Date.now();
    for (const [i, c] of [container, crashed, crashed].entries())
      await send(fullReport("rt-crash", { timestamp: now + i, containers: [c] }));
    await eventually(async () => assert.equal((await latest("rt-crash")).timestamp, now + 2));
    await wait(300);
    const alerts = await get("/alerts?serverId=rt-crash");
    assert.deepEqual(
      alerts.map((a) => a.title),
      ["Container crashed: web"],
    );
  },

  async "a report that can never be saved is refused, so the agent does not repeat it"() {
    const processes = [{ id: "1", name: "bad \u0000 name" }];
    assert.equal(await post(fullReport("rt-unsavable", { processes })), 400);
    assert.equal(await post(fullReport("rt-unsavable", { uptime: 1e15 })), 400);
    assert.equal(await post(fullReport("rt-unsavable", { cpu: 3 })), 202);
    await eventually(async () => assert.equal((await latest("rt-unsavable")).cpu, 3));
  },

  async "no report is lost while the database cannot save"() {
    const now = Date.now();
    const report = (i) => fullReport("rt-outage", { timestamp: now + i, cpu: i });
    await send(report(1));
    await eventually(async () => assert.equal((await latest("rt-outage")).cpu, 1));

    await db.query("ALTER TABLE metric_snapshots RENAME TO metric_snapshots_away");
    let sending;
    try {
      sending = send(report(2));
      await wait(1000);
    } finally {
      await db.query("ALTER TABLE metric_snapshots_away RENAME TO metric_snapshots");
    }
    await sending;
    await eventually(async () => assert.equal((await latest("rt-outage")).cpu, 2));
  },
};

await db.connect();
let failed = 0;
for (const [name, test] of Object.entries(tests)) {
  try {
    await test();
    console.log(`ok      ${name}`);
  } catch (error) {
    failed++;
    console.log(`FAILED  ${name}\n${error.message}`);
  }
}
await db.end();
console.log(failed ? `${failed} report tests failed` : "Report tests passed");
process.exit(failed ? 1 : 0);
