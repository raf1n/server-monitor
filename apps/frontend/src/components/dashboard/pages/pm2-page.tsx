import { useMemo, useState } from "react";
import { Activity, AlertCircle, Boxes, CircleOff, Loader2, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { byUrgency, cpuColor, formatMemory, formatUptime } from "@/lib/process-format";
import type { ProcessInfo, ProcessStatus, SourceStatus } from "@/lib/types";
import { useAppSelector } from "@/store";
import { selectSelectedId } from "@/features/servers/serversSelectors";
import { selectSettings } from "@/features/settings/settingsSelectors";
import { useGetProcessesQuery } from "@/features/stats/statsApi";
import { selectStats, selectStatsLoading } from "@/features/stats/statsSelectors";
import { LogsButton } from "@/components/dashboard/log-viewer";
import { SourceNotice } from "@/components/dashboard/source-notice";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

const NO_PROCESSES: ProcessInfo[] = [];

const STATUS: Record<ProcessStatus, { label: string; badge: string; dot: string }> = {
  online: {
    label: "Online",
    badge: "bg-success/15 text-success border-success/30",
    dot: "bg-success",
  },
  errored: {
    label: "Errored",
    badge: "bg-destructive/15 text-destructive border-destructive/30",
    dot: "bg-destructive",
  },
  stopping: {
    label: "Stopping",
    badge: "bg-warning/15 text-warning border-warning/30",
    dot: "bg-warning",
  },
  stopped: {
    label: "Stopped",
    badge: "bg-muted text-muted-foreground border-border",
    dot: "bg-muted-foreground",
  },
};

function emptyText(status: SourceStatus | undefined, searching: boolean): string {
  if (searching) return "No app matches your search";
  if (status === "not_running") return "PM2 is not running on this server";
  if (status === "ok") return "PM2 is running, but it has no apps";
  return "No PM2 apps to show";
}

export function Pm2Page() {
  const stats = useAppSelector(selectStats);
  const loading = useAppSelector(selectStatsLoading);
  const serverId = useAppSelector(selectSelectedId);
  const { compactMode } = useAppSelector(selectSettings);
  const [search, setSearch] = useState("");
  const { currentData: apiProcesses = NO_PROCESSES, isFetching } = useGetProcessesQuery(
    { serverId },
    { skip: import.meta.env.VITE_API_URL === undefined || !serverId },
  );

  const processes = stats?.processes ?? apiProcesses;
  const apps = useMemo(
    () => processes.filter((p) => p.source === "pm2").sort(byUrgency),
    [processes],
  );
  const query = search.trim().toLowerCase();
  const shown = apps.filter((p) => p.name.toLowerCase().includes(query));
  const count = (status: ProcessStatus) => apps.filter((p) => p.status === status).length;

  if (loading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-20 w-full" />
        <Skeleton className="h-96 w-full" />
      </div>
    );
  }

  const cards = [
    {
      label: "Online",
      value: count("online"),
      icon: Activity,
      className: "bg-success/10 text-success",
    },
    {
      label: "Errored",
      value: count("errored"),
      icon: AlertCircle,
      className: "bg-destructive/10 text-destructive",
    },
    {
      label: "Stopped",
      value: count("stopped"),
      icon: CircleOff,
      className: "bg-muted text-muted-foreground",
    },
  ];
  const number = cn("text-right font-mono tabular-nums", compactMode ? "text-xs" : "text-sm");

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold text-foreground">PM2 Apps</h1>
        <p className="text-sm text-muted-foreground">
          {apps.length} app{apps.length === 1 ? "" : "s"} on the selected server. Those that need
          attention come first.
        </p>
      </div>

      <SourceNotice source="pm2" status={stats?.pm2Status} />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {cards.map(({ label, value, icon: Icon, className }) => (
          <Card key={label} className="flex items-center gap-3 border-border p-4">
            <div className={cn("flex h-10 w-10 items-center justify-center rounded-lg", className)}>
              <Icon className="h-5 w-5" />
            </div>
            <div>
              <p className="text-2xl font-semibold text-foreground">{value}</p>
              <p className="text-xs text-muted-foreground">{label}</p>
            </div>
          </Card>
        ))}
      </div>

      <div className="rounded-lg border border-border bg-card shadow-sm">
        <div
          className={cn(
            "flex items-center justify-between gap-3 border-b border-border",
            compactMode ? "px-3 py-2" : "px-5 py-4",
          )}
        >
          <div className="flex items-center gap-2">
            <Boxes className="h-4 w-4 text-muted-foreground" />
            <h2 className="text-sm font-semibold text-foreground">Apps</h2>
            <Badge variant="secondary" className="text-[10px]">
              {shown.length}
            </Badge>
          </div>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Search apps..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search apps"
              className="h-9 w-full border-border bg-secondary/50 pl-9 text-sm sm:w-52"
            />
          </div>
        </div>

        {shown.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 py-16 text-center">
            {isFetching && !stats ? (
              <Loader2 className="h-8 w-8 animate-spin text-muted-foreground/50" />
            ) : (
              <>
                <Boxes className="h-8 w-8 text-muted-foreground/50" />
                <p className="text-sm font-medium text-muted-foreground">
                  {emptyText(stats?.pm2Status, query !== "")}
                </p>
              </>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="border-border text-xs hover:bg-transparent">
                  <TableHead className={compactMode ? "pl-3" : "pl-5"}>App</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">CPU</TableHead>
                  <TableHead className="text-right">Memory</TableHead>
                  <TableHead className="text-right">Uptime</TableHead>
                  <TableHead className="text-right">Restarts</TableHead>
                  <TableHead className={compactMode ? "pr-3" : "pr-5"}>
                    <span className="sr-only">Logs</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.map((app) => {
                  const status = STATUS[app.status] ?? STATUS.stopped;
                  return (
                    <TableRow key={app.id} className="border-border hover:bg-accent/50">
                      <TableCell
                        className={cn(
                          "font-mono font-medium text-foreground",
                          compactMode ? "pl-3 text-xs" : "pl-5 text-sm",
                        )}
                      >
                        {app.name}
                        {app.pid ? (
                          <span className="ml-2 text-muted-foreground">({app.pid})</span>
                        ) : null}
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline" className={cn("gap-1.5", status.badge)}>
                          <span className={cn("h-1.5 w-1.5 rounded-full", status.dot)} />
                          {status.label}
                        </Badge>
                      </TableCell>
                      <TableCell className={cn(number, cpuColor(app.cpu))}>
                        {app.cpu.toFixed(1)}%
                      </TableCell>
                      <TableCell className={cn(number, "text-foreground")}>
                        {formatMemory(app.memoryBytes)}
                      </TableCell>
                      <TableCell className={cn(number, "text-muted-foreground")}>
                        {formatUptime(app.uptime)}
                      </TableCell>
                      <TableCell className={cn(number, "text-muted-foreground")}>
                        {app.restarts}
                      </TableCell>
                      <TableCell className={cn("text-right", compactMode ? "pr-3" : "pr-5")}>
                        <LogsButton source="pm2" id={app.id} name={app.name} />
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </div>
    </div>
  );
}
