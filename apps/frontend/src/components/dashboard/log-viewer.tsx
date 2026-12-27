import { useEffect, useMemo, useRef, useState } from "react";
import { Loader2, ScrollText, Search } from "lucide-react";
import { useAppSelector } from "@/store";
import { selectUser } from "@/features/auth/authSelectors";
import { selectSelectedId } from "@/features/servers/serversSelectors";
import { useGetLogQuery } from "@/features/logs/logsApi";
import type { LogLine, LogReply, LogRequest } from "@/lib/types";
import { API_URL } from "@/lib/backend";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

const REFRESH_MS = 3000;
/** Agents report every 10 seconds unless set otherwise. */
const PATIENCE_MS = 30_000;

type View = "all" | LogLine["stream"];

const VIEW_LABELS: Record<View, string> = { all: "All", out: "Output", err: "Errors" };

function Problem({
  status,
  serverId,
}: {
  status: LogReply["status"] | "silent";
  serverId: string;
}) {
  const origin = API_URL || window.location.origin;
  const allow = (
    <>
      <code className="block select-all break-all rounded-md bg-muted p-3 text-left font-mono text-xs text-foreground">
        curl -fsSL {origin}/install.sh | bash -s -- --allow-logs
      </code>
      <span className="block">
        Use <code className="font-mono">sudo bash</code> if you installed the agent with sudo.
      </span>
    </>
  );
  return (
    <div className="mx-auto max-w-lg space-y-3 text-center text-sm text-muted-foreground">
      {status === "not_allowed" && (
        <>
          <p>Reading logs is turned off on this server. To allow it, run this there:</p>
          {allow}
        </>
      )}
      {status === "silent" && (
        <>
          <p>
            The agent has not answered yet. It may be offline, or too old to send logs. To update it
            and allow logs, run this on the server:
          </p>
          {allow}
        </>
      )}
      {status === "shared_key" && (
        <p>
          This server uses an API key that works for all servers, and those cannot send logs. Create
          a key with the server ID <code className="font-mono text-foreground">{serverId}</code>,
          and run its install command on the server with{" "}
          <code className="font-mono text-foreground">--allow-logs</code> at the end.
        </p>
      )}
      {status === "not_found" && <p>This app is no longer on the server.</p>}
      {status === "error" && (
        <p>The agent could not read this log. Its own log on the server says why.</p>
      )}
    </div>
  );
}

function LogContent({ serverId, source, id }: LogRequest & { serverId: string }) {
  const { data, isError } = useGetLogQuery(
    { serverId, source, id },
    { pollingInterval: REFRESH_MS, refetchOnMountOrArgChange: true },
  );
  const reply = data?.reply;
  // PM2 keeps output and errors in separate files, so their order is not known.
  const views: View[] = source === "docker" ? ["all", "out", "err"] : ["out", "err"];
  const [view, setView] = useState<View>(views[0]);
  const [search, setSearch] = useState("");
  const [impatient, setImpatient] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);

  useEffect(() => {
    const timer = setTimeout(() => setImpatient(true), PATIENCE_MS);
    return () => clearTimeout(timer);
  }, []);

  const lines = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (reply?.lines ?? []).filter(
      (l) => (view === "all" || l.stream === view) && l.text.toLowerCase().includes(q),
    );
  }, [reply, view, search]);

  // Follow new lines, unless someone scrolled up to read.
  useEffect(() => {
    if (atEnd.current && box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [lines]);

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex rounded-lg border border-border bg-secondary/50 p-0.5">
          {views.map((v) => (
            <button
              key={v}
              onClick={() => setView(v)}
              aria-pressed={view === v}
              className={cn(
                "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                view === v
                  ? "bg-accent text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {VIEW_LABELS[v]}
            </button>
          ))}
        </div>
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search these lines..."
            aria-label="Search these lines"
            className="h-9 pl-9 text-sm"
          />
        </div>
      </div>

      <div
        ref={box}
        tabIndex={0}
        role="log"
        aria-label="Log lines"
        onScroll={({ currentTarget: el }) => {
          atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
        }}
        className="h-[55vh] overflow-auto rounded-md border border-border bg-card p-3"
      >
        {reply?.status === "ok" ? (
          lines.length > 0 ? (
            lines.map((line, i) => (
              <div
                key={i}
                className={cn(
                  "whitespace-pre-wrap break-all font-mono text-xs leading-5",
                  line.stream === "err" ? "text-destructive" : "text-foreground",
                )}
              >
                {line.text || " "}
              </div>
            ))
          ) : (
            <p className="py-16 text-center text-sm text-muted-foreground">
              {search ? "No line matches your search" : "Nothing here"}
            </p>
          )
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-3">
            {reply ? (
              <Problem status={reply.status} serverId={serverId} />
            ) : impatient ? (
              <Problem status="silent" serverId={serverId} />
            ) : (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" /> Waiting for the server&apos;s next
                report...
              </p>
            )}
          </div>
        )}
      </div>
      {isError && (
        <p role="alert" className="text-sm text-destructive">
          The dashboard could not be reached. Trying again.
        </p>
      )}
    </>
  );
}

/** A button that opens an app's log. Only admins see it. */
export function LogsButton({ source, id, name }: LogRequest & { name: string }) {
  const isAdmin = useAppSelector(selectUser)?.role === "admin";
  const serverId = useAppSelector(selectSelectedId);
  const [open, setOpen] = useState(false);
  if (!isAdmin || !serverId) return null;

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        className="h-7 gap-1.5 px-2 font-sans text-xs"
        aria-label={`Logs of ${name}`}
        onClick={() => setOpen(true)}
      >
        <ScrollText className="h-3.5 w-3.5" /> Logs
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-4xl">
          <DialogHeader>
            <DialogTitle>Logs of {name}</DialogTitle>
            <DialogDescription>
              The last 200 lines, updated while this is open. Common kinds of passwords and keys are
              hidden, but others can still show up.
            </DialogDescription>
          </DialogHeader>
          <LogContent serverId={serverId} source={source} id={id} />
        </DialogContent>
      </Dialog>
    </>
  );
}
