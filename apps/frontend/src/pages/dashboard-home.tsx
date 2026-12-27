import { useMemo } from "react";
import { Activity, Boxes, Cpu, HardDrive, MemoryStick, Waypoints } from "lucide-react";
import { Link } from "react-router-dom";
import { useAppSelector } from "@/store";
import { useGetServersQuery } from "@/features/servers/serversApi";
import { useGetStatsHistoryQuery } from "@/features/stats/statsApi";
import { useGetThresholdsQuery } from "@/features/alerts/alertsApi";
import {
  selectSelectedId,
  selectTimeRange,
  selectServers,
} from "@/features/servers/serversSelectors";
import { selectSettings } from "@/features/settings/settingsSelectors";
import {
  selectStats,
  selectChartHistory,
  selectStatsLoading,
} from "@/features/stats/statsSelectors";
import { selectAlerts } from "@/features/alerts/alertsSelectors";
import { AlertList } from "@/components/dashboard/alert-list";
import { ChartCard } from "@/components/dashboard/chart-card";
import { DiskBarChart, NetworkChart, TimeSeriesChart } from "@/components/dashboard/charts";
import { StatCard, statusFromValue } from "@/components/dashboard/stat-card";
import { SummaryCard } from "@/components/dashboard/summary-card";
import { byUrgency } from "@/lib/process-format";
import { TIME_RANGES } from "@/lib/types";
import { cn } from "@/lib/utils";

/** How many the home page names. The pages behind the links show all of them. */
const SUMMARY_APPS = 3;
const SUMMARY_PORTS = 8;

export function DashboardHome() {
  const stats = useAppSelector(selectStats);
  const loading = useAppSelector(selectStatsLoading);
  const chartHistory = useAppSelector(selectChartHistory);
  const serverId = useAppSelector(selectSelectedId);
  const timeRange = useAppSelector(selectTimeRange);
  const settings = useAppSelector(selectSettings);
  const servers = useAppSelector(selectServers);
  const alerts = useAppSelector(selectAlerts);

  const { data: apiServers = [] } = useGetServersQuery();
  const allServers = servers.length > 0 ? servers : apiServers;

  useGetStatsHistoryQuery(
    { serverId: serverId!, range: timeRange },
    // The chart shows the last response, so a cached range must be fetched again.
    { skip: !serverId, refetchOnMountOrArgChange: true },
  );

  const { data: thresholds } = useGetThresholdsQuery();

  const history = useMemo(() => {
    const oldest = Date.now() - TIME_RANGES[timeRange].rangeMs;
    return chartHistory.filter((p) => p.timestamp >= oldest);
  }, [chartHistory, timeRange]);

  const cpuData = useMemo(() => history.map((p) => ({ value: p.cpu })), [history]);
  const memData = useMemo(() => history.map((p) => ({ value: p.memory })), [history]);
  const diskData = useMemo(() => history.map((p) => ({ value: p.disk })), [history]);
  const procData = useMemo(
    () => history.map(() => ({ value: stats?.activeProcesses ?? 0 })),
    [history, stats],
  );

  const thresholdConfig = useMemo(() => {
    if (thresholds) {
      return {
        cpu: [thresholds.cpuWarn, thresholds.cpuCritical] as [number, number],
        mem: [thresholds.memWarn, thresholds.memCritical] as [number, number],
        disk: [thresholds.diskCritical, thresholds.diskCritical] as [number, number],
      };
    }
    return {
      cpu: [
        Number(settings.cpuWarnThreshold) || 70,
        Number(settings.cpuCriticalThreshold) || 85,
      ] as [number, number],
      mem: [
        Number(settings.memWarnThreshold) || 80,
        Number(settings.memCriticalThreshold) || 90,
      ] as [number, number],
      disk: [
        Number(settings.diskCriticalThreshold) || 90,
        Number(settings.diskCriticalThreshold) || 90,
      ] as [number, number],
    };
  }, [
    thresholds,
    settings.cpuCriticalThreshold,
    settings.cpuWarnThreshold,
    settings.memCriticalThreshold,
    settings.memWarnThreshold,
    settings.diskCriticalThreshold,
  ]);

  const cpuStatus = stats ? statusFromValue(stats.cpu, thresholdConfig.cpu) : "good";
  const memStatus = stats ? statusFromValue(stats.memory, thresholdConfig.mem) : "good";
  const diskStatus = stats ? statusFromValue(stats.disk, thresholdConfig.disk) : "good";
  const procStatus: "good" | "warning" | "critical" =
    stats && stats.activeProcesses === 0 ? "warning" : "good";

  const apps = (stats?.processes ?? []).filter((p) => p.source === "pm2").sort(byUrgency);
  const notOnline = apps.filter((p) => p.status !== "online");
  const pm2Unreadable = stats?.pm2Status === "no_permission" || stats?.pm2Status === "error";
  const ports = [...new Set((stats?.ports ?? []).map((p) => p.localPort))].sort((a, b) => a - b);

  return (
    <div className={settings.compactMode ? "space-y-3" : "space-y-6"}>
      <div className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold text-foreground">Overview</h1>
        <p className="text-sm text-muted-foreground">
          {!loading && allServers.length === 0 ? (
            <>
              No servers yet.{" "}
              <Link to="/api-keys" className="font-medium text-foreground underline">
                Create an API key
              </Link>{" "}
              to add the first one.
            </>
          ) : (
            <>
              Real-time metrics for{" "}
              <span className="font-medium text-foreground">
                {allServers.find((s) => s.id === serverId)?.name}
              </span>
            </>
          )}
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          title="CPU Usage"
          value={stats?.cpu ?? 0}
          data={cpuData}
          status={cpuStatus}
          loading={loading}
          icon={Cpu}
        />
        <StatCard
          title="Memory Usage"
          value={stats?.memory ?? 0}
          data={memData}
          status={memStatus}
          loading={loading}
          icon={MemoryStick}
        />
        <StatCard
          title="Disk Usage"
          value={stats?.disk ?? 0}
          data={diskData}
          status={diskStatus}
          loading={loading}
          icon={HardDrive}
        />
        <StatCard
          title="Active Processes"
          value={stats?.activeProcesses ?? 0}
          unit=""
          data={procData}
          status={procStatus}
          loading={loading}
          icon={Activity}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ChartCard
          title="CPU Usage Over Time"
          subtitle="Percentage of total CPU capacity"
          loading={loading}
        >
          <TimeSeriesChart
            data={history}
            dataKey="cpu"
            color="hsl(var(--chart-1))"
            timeRange={timeRange}
            animate={settings.chartAnimations}
          />
        </ChartCard>
        <ChartCard
          title="Memory Usage Over Time"
          subtitle="Percentage of total memory"
          loading={loading}
        >
          <TimeSeriesChart
            data={history}
            dataKey="memory"
            color="hsl(var(--chart-2))"
            timeRange={timeRange}
            animate={settings.chartAnimations}
          />
        </ChartCard>
        <ChartCard
          title="Disk Usage Per Mount"
          subtitle="Used space by filesystem mount"
          loading={loading}
        >
          <DiskBarChart data={stats?.mounts ?? []} animate={settings.chartAnimations} />
        </ChartCard>
        <ChartCard
          title="Network Traffic"
          subtitle="Inbound and outbound throughput (KB/s)"
          loading={loading}
        >
          <NetworkChart data={history} timeRange={timeRange} animate={settings.chartAnimations} />
        </ChartCard>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <div className="flex flex-col gap-4">
          <SummaryCard
            title="PM2 Apps"
            to="/pm2"
            icon={Boxes}
            loading={loading}
            value={
              apps.length > 0
                ? `${apps.length - notOnline.length} of ${apps.length} online`
                : pm2Unreadable
                  ? "Unknown"
                  : "None"
            }
          >
            {pm2Unreadable && <p>The agent could not read PM2</p>}
            {notOnline.slice(0, SUMMARY_APPS).map((app) => (
              <p
                key={app.id}
                className={cn("truncate", app.status === "errored" && "text-destructive")}
              >
                {app.name} is {app.status}
              </p>
            ))}
            {notOnline.length > SUMMARY_APPS && <p>and {notOnline.length - SUMMARY_APPS} more</p>}
          </SummaryCard>
          <SummaryCard
            title="Ports"
            to="/ports"
            icon={Waypoints}
            loading={loading}
            value={`${ports.length} open`}
          >
            <p>
              {ports.slice(0, SUMMARY_PORTS).join(", ")}
              {ports.length > SUMMARY_PORTS && ` and ${ports.length - SUMMARY_PORTS} more`}
            </p>
          </SummaryCard>
        </div>
        <div className="xl:col-span-2">
          <AlertList alerts={alerts} loading={loading} />
        </div>
      </div>
    </div>
  );
}
