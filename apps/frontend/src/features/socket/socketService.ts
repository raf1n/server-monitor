import type { Socket } from "socket.io-client";
import { io } from "socket.io-client";
import type { ServerStats, AlertEvent } from "@/lib/types";
import { SOCKET_URL } from "@/lib/backend";
import { setStats, appendToChartHistory } from "@/features/stats/statsSlice";
import { addAlert } from "@/features/alerts/alertsSlice";
import { setConnection } from "./socketSlice";

let socket: Socket | null = null;
let subscribedServerId: string | null = null;

function cleanup() {
  if (socket) {
    socket.removeAllListeners();
    socket.disconnect();
    socket = null;
  }
}

export function connect(dispatch: any, getState: () => any) {
  cleanup();

  const state = getState();
  const { selectedId } = state.servers;
  if (!selectedId) return;

  dispatch(setConnection("connecting"));

  subscribedServerId = selectedId;

  socket = io(SOCKET_URL, {
    transports: ["websocket"],
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 2000,
    withCredentials: true,
  });

  socket.on("connect", () => {
    dispatch(setConnection("connected"));
    if (subscribedServerId) {
      socket!.emit("subscribe", { serverId: subscribedServerId });
    }
  });

  socket.on("disconnect", () => {
    dispatch(setConnection("disconnected"));
  });

  socket.on("connect_error", () => {
    dispatch(setConnection("disconnected"));
  });

  socket.on("stats", (data: ServerStats) => {
    const currentId = getState().servers.selectedId;
    if (data.serverId !== currentId) return;

    dispatch(setStats(data));
    const { timestamp, cpu, memory, disk, networkIn, networkOut } = data;
    const point = { timestamp, cpu, memory, disk, networkIn, networkOut };
    dispatch(appendToChartHistory({ point, range: getState().servers.timeRange }));
  });

  socket.on("alert", (alert: AlertEvent & { serverId: string }) => {
    const currentId = getState().servers.selectedId;
    if (alert.serverId !== currentId) return;

    dispatch(
      addAlert({
        id: alert.id,
        title: alert.title,
        message: alert.message,
        severity: alert.severity as AlertEvent["severity"],
        timestamp:
          typeof alert.timestamp === "number"
            ? alert.timestamp
            : new Date(alert.timestamp).getTime(),
        source: alert.source,
        acknowledged: alert.acknowledged,
      }),
    );
  });
}

export function disconnect() {
  cleanup();
}

export function switchRoom(serverId: string) {
  if (socket?.connected && subscribedServerId && subscribedServerId !== serverId) {
    socket.emit("unsubscribe", { serverId: subscribedServerId });
  }

  subscribedServerId = serverId;

  if (socket?.connected) {
    socket.emit("subscribe", { serverId });
  }
}
