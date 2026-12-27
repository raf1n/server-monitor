# Server Monitor Agent

Collects CPU, memory, disk, network, processes, PM2 apps and Docker containers, and sends them to the Server Monitor backend.

## Install

Create a key on the dashboard's **API Keys** page and paste the command it shows you. Run it as the user who runs your PM2 apps. No root needed.

```bash
curl -fsSL https://your-server.com/install.sh | bash -s -- --api-key <key> --server-id <id>
```

Run it again to update, or with `--uninstall` to remove it. `--help` lists all options.

## See what the agent can read

```bash
node ~/.server-monitor-agent/agent.js --check
```

## Settings

In `agent.env`, next to `agent.js`. Environment variables and command line options win over the file.

| Setting | Default | Description |
|---|---|---|
| `SERVER_ID` | `srv-<hostname>` | Name of this server in the dashboard |
| `API_URL` | set by the installer | Dashboard address |
| `API_KEY` | | Key from the dashboard, or the backend's `AGENT_API_KEY` |
| `INTERVAL_MS` | `10000` | Time between reports |

Needs Linux or macOS. The installer downloads Node.js if version 18 or newer is missing (Linux only).
