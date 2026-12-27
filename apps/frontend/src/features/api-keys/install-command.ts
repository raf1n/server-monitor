/** The line to paste on a server. It works with and without sudo. */
export function installCommand(origin: string, apiKey: string, serverId: string): string {
  return `curl -fsSL ${origin}/install.sh | bash -s -- --api-url ${origin} --api-key ${apiKey} --server-id '${serverId}'`;
}
