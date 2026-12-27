import type { ServerInfo, ServerStatus } from "@/lib/types";

/** A disabled server is not watched, so its last known status means nothing. */
export function shownStatus(server: ServerInfo): ServerStatus | "disabled" {
  return server.disabled ? "disabled" : server.status;
}
