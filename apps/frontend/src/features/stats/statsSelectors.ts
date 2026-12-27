import type { RootState } from "@/store";
import { serversApi } from "@/features/servers/serversApi";

const selectServerList = serversApi.endpoints.getServers.select();

export const selectStats = (state: RootState) => state.stats.stats;
export const selectChartHistory = (state: RootState) => state.stats.chartHistory;
/** Without any server there is nothing to connect to, so nothing is loading either. */
export const selectStatsLoading = (state: RootState) =>
  state.socket.connection === "connecting" && selectServerList(state).data?.length !== 0;
