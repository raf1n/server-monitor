import type { SourceStatus } from "@server-monitor/shared";

/** What a failed socket connection says about the service behind it. */
export function statusFromError(err: unknown): SourceStatus {
  const code = (err as NodeJS.ErrnoException)?.code;
  if (code === "EACCES" || code === "EPERM") return "no_permission";
  if (code === "ENOENT" || code === "ECONNREFUSED" || code === "ENOTDIR") return "not_running";
  return "error";
}
