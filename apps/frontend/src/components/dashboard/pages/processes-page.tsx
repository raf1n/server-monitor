import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, Loader2, Search, Workflow } from "lucide-react";
import { cn } from "@/lib/utils";
import { cpuColor, formatMemory } from "@/lib/process-format";
import type { ProcessInfo } from "@/lib/types";
import { useAppSelector } from "@/store";
import { selectSelectedId } from "@/features/servers/serversSelectors";
import { selectSettings } from "@/features/settings/settingsSelectors";
import { useGetProcessesQuery } from "@/features/stats/statsApi";
import { selectStats, selectStatsLoading } from "@/features/stats/statsSelectors";
import { Badge } from "@/components/ui/badge";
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

type View = "cpu" | "memory";
type SortKey = View | "name";

const VIEWS: Record<View, string> = { cpu: "CPU", memory: "Memory" };

const COLUMNS: { key: SortKey; label: string }[] = [
  { key: "name", label: "Name" },
  { key: "cpu", label: "CPU" },
  { key: "memory", label: "Memory" },
];

export function ProcessesPage() {
  const stats = useAppSelector(selectStats);
  const loading = useAppSelector(selectStatsLoading);
  const serverId = useAppSelector(selectSelectedId);
  const { compactMode } = useAppSelector(selectSettings);
  const [search, setSearch] = useState("");
  const [view, setView] = useState<View>("cpu");
  const [sort, setSort] = useState<{ key: SortKey; ascending: boolean }>({
    key: "cpu",
    ascending: false,
  });
  const { currentData: apiProcesses = NO_PROCESSES, isFetching } = useGetProcessesQuery(
    { serverId },
    { skip: import.meta.env.VITE_API_URL === undefined || !serverId },
  );

  const processes = stats?.processes ?? apiProcesses;

  const shown = useMemo(() => {
    const query = search.trim().toLowerCase();
    return processes
      .filter(
        (p) => p.source !== "pm2" && p.sortBy === view && p.name.toLowerCase().includes(query),
      )
      .sort((a, b) => {
        const order =
          sort.key === "name" ? a.name.localeCompare(b.name) : a[sort.key] - b[sort.key];
        return sort.ascending ? order : -order;
      });
  }, [processes, search, view, sort]);

  const showView = (next: View) => {
    setView(next);
    setSort({ key: next, ascending: false });
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-96 w-full" />
      </div>
    );
  }

  const number = cn("text-right font-mono tabular-nums", compactMode ? "text-xs" : "text-sm");

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold text-foreground">Processes</h1>
        <p className="text-sm text-muted-foreground">
          {stats ? `${stats.activeProcesses} processes on the selected server. ` : ""}
          These use the most CPU or memory.
        </p>
      </div>

      <div className="rounded-lg border border-border bg-card shadow-sm">
        <div
          className={cn(
            "flex flex-col gap-3 border-b border-border sm:flex-row sm:items-center sm:justify-between",
            compactMode ? "px-3 py-2" : "px-5 py-4",
          )}
        >
          <div className="flex items-center gap-2">
            <Workflow className="h-4 w-4 text-muted-foreground" />
            <h2 className="text-sm font-semibold text-foreground">Most {VIEWS[view]}</h2>
            <Badge variant="secondary" className="text-[10px]">
              {shown.length}
            </Badge>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex rounded-lg border border-border bg-secondary/50 p-0.5">
              {(Object.keys(VIEWS) as View[]).map((v) => (
                <button
                  key={v}
                  onClick={() => showView(v)}
                  aria-pressed={view === v}
                  className={cn(
                    "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                    view === v
                      ? "bg-accent text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {VIEWS[v]}
                </button>
              ))}
            </div>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder="Search processes..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label="Search processes"
                className="h-9 w-full border-border bg-secondary/50 pl-9 text-sm sm:w-52"
              />
            </div>
          </div>
        </div>

        {shown.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 py-16 text-center">
            {isFetching && !stats ? (
              <Loader2 className="h-8 w-8 animate-spin text-muted-foreground/50" />
            ) : (
              <>
                <Workflow className="h-8 w-8 text-muted-foreground/50" />
                <p className="text-sm font-medium text-muted-foreground">
                  {search ? "No process matches your search" : "No processes reported yet"}
                </p>
              </>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="border-border hover:bg-transparent">
                  {COLUMNS.map(({ key, label }) => {
                    const Icon =
                      sort.key !== key ? ArrowUpDown : sort.ascending ? ArrowUp : ArrowDown;
                    return (
                      <TableHead
                        key={key}
                        aria-sort={
                          sort.key !== key ? "none" : sort.ascending ? "ascending" : "descending"
                        }
                        className={key === "name" ? "pl-5" : key === "memory" ? "pr-5" : ""}
                      >
                        <button
                          onClick={() =>
                            setSort({
                              key,
                              ascending: sort.key === key ? !sort.ascending : key === "name",
                            })
                          }
                          className={cn(
                            "flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground",
                            key !== "name" && "ml-auto",
                          )}
                        >
                          {label}
                          <Icon className={cn("h-3 w-3", sort.key !== key && "opacity-40")} />
                        </button>
                      </TableHead>
                    );
                  })}
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.map((p) => (
                  <TableRow key={p.id} className="border-border hover:bg-accent/50">
                    <TableCell
                      className={cn(
                        "pl-5 font-mono font-medium text-foreground",
                        compactMode ? "text-xs" : "text-sm",
                      )}
                    >
                      {p.name}
                      {p.pid ? <span className="ml-2 text-muted-foreground">({p.pid})</span> : null}
                    </TableCell>
                    <TableCell className={cn(number, cpuColor(p.cpu))}>
                      {p.cpu.toFixed(1)}%
                    </TableCell>
                    <TableCell className={cn(number, "pr-5 text-foreground")}>
                      {formatMemory(p.memoryBytes)}
                      <span className="ml-2 text-muted-foreground">{p.memory.toFixed(1)}%</span>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </div>
    </div>
  );
}
