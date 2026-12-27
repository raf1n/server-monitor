import type { ProcessInfo, ProcessStatus } from "@/lib/types";

export function formatUptime(seconds: number): string {
  if (seconds === 0) return "-";
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m`;
}

export function formatMemory(bytes: number): string {
  if (bytes === 0) return "-";
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) return `${(mb / 1024).toFixed(1)} GB`;
  return `${mb.toFixed(0)} MB`;
}

export function cpuColor(cpu: number): string {
  if (cpu >= 70) return "text-destructive";
  if (cpu >= 40) return "text-warning";
  return "text-foreground";
}

const URGENCY: Record<ProcessStatus, number> = { errored: 0, stopping: 1, stopped: 2, online: 3 };

/** Apps that need attention first: crashed, then not running, then the most restarts. */
export function byUrgency(a: ProcessInfo, b: ProcessInfo): number {
  return (
    URGENCY[a.status] - URGENCY[b.status] ||
    b.restarts - a.restarts ||
    a.name.localeCompare(b.name) ||
    a.id.localeCompare(b.id)
  );
}
