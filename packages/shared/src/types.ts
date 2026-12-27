export interface ContainerStats {
  id: string;
  name: string;
  image: string;
  state: string;
  status: string;
  cpuPercent: number;
  memoryUsage: number;
  memoryLimit: number;
  memoryPercent: number;
  networkRx: number;
  networkTx: number;
  blockRead: number;
  blockWrite: number;
  restartCount: number;
  ports: string[];
  composeProject?: string;
}

export type ServerStatus = "online" | "offline" | "degraded";

export type Severity = "critical" | "warning" | "info";

export type ProcessStatus = "online" | "stopped" | "errored" | "stopping";

export type SourceStatus = "ok" | "not_running" | "no_permission" | "error";

export interface ServerInfo {
  id: string;
  /** The label when there is one, otherwise the name that the agent sends. */
  name: string;
  label?: string;
  disabled?: boolean;
  host: string;
  status: ServerStatus;
  agentIntervalMs?: number;
  agentVersion?: string;
}

export interface ProcessInfo {
  id: string;
  name: string;
  status: ProcessStatus;
  cpu: number;
  memory: number;
  memoryBytes: number;
  uptime: number;
  restarts: number;
  pid?: number;
  source?: "pm2" | "system";
  sortBy?: "cpu" | "memory";
}

export interface PortInfo {
  localPort: number;
  localAddress: string;
  protocol: string;
  state: string;
  pid: number | null;
  process: string;
}

export interface DiskMount {
  mount: string;
  used: number;
  total: number;
}

export interface AlertEvent {
  id: string;
  title: string;
  message: string;
  severity: Severity;
  timestamp: number;
  source: string;
  acknowledged: boolean;
}

export interface MetricPoint {
  timestamp: number;
  cpu: number;
  memory: number;
  disk: number;
  networkIn: number;
  networkOut: number;
}

export interface ServerStats {
  serverId: string;
  host?: string;
  name?: string;
  version?: string;
  intervalMs?: number;
  timestamp: number;
  cpu: number;
  memory: number;
  memoryUsed: number;
  memoryTotal: number;
  disk: number;
  diskUsed: number;
  diskTotal: number;
  networkIn: number;
  networkOut: number;
  activeProcesses: number;
  loadAvg: [number, number, number];
  uptime: number;
  mounts: DiskMount[];
  processes: ProcessInfo[];
  containers?: ContainerStats[];
  /** Whether the agent could read Docker and PM2. Only sent live. */
  dockerStatus?: SourceStatus;
  pm2Status?: SourceStatus;
  ports: PortInfo[];
  /** Only made up by the dashboard's demo mode. */
  history?: MetricPoint[];
  alerts?: AlertEvent[];
}

/** An app whose log an admin is looking at. `id` is the one from the server's reports. */
export interface LogRequest {
  source: "pm2" | "docker";
  id: string;
}

export interface LogLine {
  stream: "out" | "err";
  text: string;
}

export interface LogReply extends LogRequest {
  /**
   * `not_allowed`: the agent was installed without --allow-logs.
   * `shared_key`: set by the backend, because only a key for this one server may send logs.
   */
  status: "ok" | "not_allowed" | "not_found" | "error" | "shared_key";
  lines: LogLine[];
}
