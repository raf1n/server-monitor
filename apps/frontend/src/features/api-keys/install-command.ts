/** The line to paste on a server. It works with and without sudo. */
export function installCommand(
  origin: string,
  apiKey: string,
  serverId: string,
  allowLogs: boolean,
): string {
  // Always says which, because the installer otherwise keeps what the server had before.
  const logs = allowLogs ? "--allow-logs" : "--no-logs";
  return `curl -fsSL ${origin}/install.sh | bash -s -- --api-url ${origin} --api-key ${apiKey} --server-id '${serverId}' ${logs}`;
}
