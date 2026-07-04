import { useEffect, useMemo, useState } from "react";
import {
  Box,
  CircleOff,
  Container,
  Cpu,
  Loader2,
  MemoryStick,
  Search,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useAppSelector } from "@/store";
import { selectSelectedId } from "@/features/servers/serversSelectors";
import { selectSettings } from "@/features/settings/settingsSelectors";
import { selectStats, selectStatsLoading } from "@/features/stats/statsSelectors";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import type { ContainerStats } from "@/lib/types";

function formatBytes(bytes: number): string {
  if (bytes === 0) return "0";
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) return `${gb.toFixed(1)} GB`;
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(0)} MB`;
  return `${(bytes / 1024).toFixed(0)} KB`;
}


const STATE_META: Record<string, { label: string; className: string }> = {
  running: {
    label: "Running",
    className: "bg-success/15 text-success border-success/30",
  },
  exited: {
    label: "Exited",
    className: "bg-muted text-muted-foreground border-border",
  },
  paused: {
    label: "Paused",
    className: "bg-warning/15 text-warning border-warning/30",
  },
  restarting: {
    label: "Restarting",
    className: "bg-warning/15 text-warning border-warning/30",
  },
  dead: {
    label: "Dead",
    className: "bg-destructive/15 text-destructive border-destructive/30",
  },
};

function ContainerCard({
  container,
  compactMode,
}: {
  container: ContainerStats;
  compactMode: boolean;
}) {
  const stateMeta = STATE_META[container.state] ?? STATE_META.exited;
  const cpuColor =
    container.cpuPercent > 50
      ? "text-destructive"
      : container.cpuPercent > 20
        ? "text-warning"
        : "text-foreground";

  return (
    <Card
      className={cn(
        "border-border transition-colors hover:bg-accent/30",
        compactMode ? "p-3" : "p-4",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className={cn(
              "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg",
              container.state === "running"
                ? "bg-success/10"
                : "bg-muted",
            )}
          >
            <Container
              className={cn(
                "h-4 w-4",
                container.state === "running"
                  ? "text-success"
                  : "text-muted-foreground",
              )}
            />
          </div>
          <div className="min-w-0">
            <p
              className={cn(
                "font-semibold text-foreground truncate",
                compactMode ? "text-sm" : "text-base",
              )}
            >
              {container.name}
            </p>
            <p className="text-xs text-muted-foreground truncate">
              {container.image}
            </p>
          </div>
        </div>
        <Badge
          variant="outline"
          className={cn("shrink-0 text-[10px]", stateMeta.className)}
        >
          {stateMeta.label}
        </Badge>
      </div>

      <div className="mt-3 flex flex-wrap gap-4">
        {container.state === "running" ? (
          <>
            <div className="flex items-center gap-1.5">
              <Cpu className={cn("shrink-0", cpuColor, compactMode ? "h-3.5 w-3.5" : "h-4 w-4")} />
              <span className={cn("font-mono tabular-nums", cpuColor, compactMode ? "text-xs" : "text-sm")}>
                {container.cpuPercent.toFixed(1)}%
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <MemoryStick className="h-3.5 w-3.5 shrink-0 text-primary" />
              <span className={cn("font-mono tabular-nums text-foreground", compactMode ? "text-xs" : "text-sm")}>
                {formatBytes(container.memoryUsage)}
                <span className="text-muted-foreground">
                  {" "}/ {formatBytes(container.memoryLimit)}
                </span>
              </span>
            </div>
          </>
        ) : null}
        <div className={cn("flex items-center gap-1.5", compactMode ? "text-xs" : "text-sm")}>
          <span className="font-mono tabular-nums text-muted-foreground">
            {container.status}
          </span>
        </div>
      </div>

      {container.ports.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">
          {container.ports.map((port, i) => (
            <Badge
              key={i}
              variant="outline"
              className="border-border bg-secondary/50 text-[10px] font-mono"
            >
              {port}
            </Badge>
          ))}
        </div>
      )}

      <div className="mt-1 flex items-center gap-3 text-[10px] text-muted-foreground">
        <span>ID: {container.id}</span>
        {container.restartCount > 0 && (
          <span>
            Restarts: {container.restartCount}
          </span>
        )}
        {container.composeProject && (
          <span>Project: {container.composeProject}</span>
        )}
      </div>
    </Card>
  );
}

export function ContainersPage() {
  const stats = useAppSelector(selectStats);
  const loading = useAppSelector(selectStatsLoading);
  const serverId = useAppSelector(selectSelectedId);
  const settings = useAppSelector(selectSettings);
  const compactMode = settings.compactMode;
  const [search, setSearch] = useState("");
  const [filterState, setFilterState] = useState<string>("all");
  const [apiContainers, setApiContainers] = useState<ContainerStats[]>([]);
  const [apiLoading, setApiLoading] = useState(false);

  useEffect(() => {
    if (import.meta.env.VITE_API_URL === undefined || !serverId) {
      setApiContainers([]);
      return;
    }

    setApiLoading(true);
    const controller = new AbortController();
    api.containers
      .list(serverId, controller.signal)
      .then((data) => setApiContainers(Array.isArray(data) ? data : []))
      .catch((err) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        console.warn("Failed to fetch containers:", err);
      })
      .finally(() => setApiLoading(false));
    return () => controller.abort();
  }, [serverId]);

  const containers = stats?.containers ?? apiContainers;

  const runningCount = containers.filter((c) => c.state === "running").length;
  const exitedCount = containers.filter((c) => c.state === "exited").length;
  const totalCount = containers.length;

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim();
    let list = q
      ? containers.filter(
          (c) =>
            c.name.toLowerCase().includes(q) ||
            c.image.toLowerCase().includes(q) ||
            c.id.includes(q) ||
            (c.composeProject || "").toLowerCase().includes(q),
        )
      : [...containers];

    if (filterState !== "all") {
      list = list.filter((c) => c.state === filterState);
    }

    return list;
  }, [containers, search, filterState]);

  const stateFilters = ["all", "running", "exited"];

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="flex flex-col gap-1">
          <Skeleton className="h-6 w-40" />
          <Skeleton className="h-4 w-64" />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-20 w-full" />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-32 w-full" />
          ))}
        </div>
      </div>
    );
  }

  if (!serverId && !stats) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-24 text-center">
        <Loader2 className="h-10 w-10 animate-spin text-muted-foreground/40" />
        <h2 className="text-base font-semibold text-foreground">Waiting for an agent to connect</h2>
        <p className="text-sm text-muted-foreground">
          Start the backend and run{" "}
          <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">pnpm dev:agent</code>{" "}
          to see containers.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold text-foreground">Containers</h1>
        <p className="text-sm text-muted-foreground">
          {totalCount} container{totalCount !== 1 ? "s" : ""} on the selected server
        </p>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Card className="flex items-center gap-3 border-border p-4">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-success/10">
            <Container className="h-5 w-5 text-success" />
          </div>
          <div>
            <p className="text-2xl font-semibold text-foreground">{runningCount}</p>
            <p className="text-xs text-muted-foreground">Running</p>
          </div>
        </Card>
        <Card className="flex items-center gap-3 border-border p-4">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-muted">
            <CircleOff className="h-5 w-5 text-muted-foreground" />
          </div>
          <div>
            <p className="text-2xl font-semibold text-foreground">{exitedCount}</p>
            <p className="text-xs text-muted-foreground">Exited</p>
          </div>
        </Card>
        <Card className="flex items-center gap-3 border-border p-4">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10">
            <Box className="h-5 w-5 text-primary" />
          </div>
          <div>
            <p className="text-2xl font-semibold text-foreground">{totalCount}</p>
            <p className="text-xs text-muted-foreground">Total</p>
          </div>
        </Card>
      </div>

      <div className="rounded-lg border border-border bg-card shadow-sm">
        <div
          className={cn(
            "flex flex-col gap-3 border-b border-border sm:flex-row sm:items-center sm:justify-between",
            compactMode ? "px-3 py-2" : "px-5 py-4",
          )}
        >
          <div className="flex items-center gap-2">
            <Container className="h-4 w-4 text-muted-foreground" />
            <h3 className="text-sm font-semibold text-foreground">
              All Containers
            </h3>
            <Badge variant="secondary" className="text-[10px]">
              {filtered.length}
            </Badge>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex rounded-lg border border-border bg-secondary/50 p-0.5">
              {stateFilters.map((s) => (
                <button
                  key={s}
                  onClick={() => setFilterState(s)}
                  className={cn(
                    "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                    filterState === s
                      ? "bg-accent text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {s === "all" ? "All" : s.charAt(0).toUpperCase() + s.slice(1)}
                </button>
              ))}
            </div>

            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder="Filter containers..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label="Filter containers"
                className="h-9 w-full border-border bg-secondary/50 pl-9 text-sm sm:w-52"
              />
            </div>
          </div>
        </div>

        {apiLoading && filtered.length === 0 ? (
          <div className="flex items-center justify-center gap-2 py-12 text-center">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground/50" />
            <p className="text-sm text-muted-foreground">Loading containers...</p>
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 py-16 text-center">
            <Container className="h-8 w-8 text-muted-foreground/50" />
            <p className="text-sm font-medium text-muted-foreground">No containers found</p>
            <p className="text-xs text-muted-foreground/70">
              {search
                ? "No containers match your filter"
                : "Docker is not running or no containers detected"}
            </p>
          </div>
        ) : (
          <div className={cn("grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-3", compactMode && "gap-3 p-3")}>
            {filtered.map((container) => (
              <ContainerCard
                key={container.id}
                container={container}
                compactMode={compactMode}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
