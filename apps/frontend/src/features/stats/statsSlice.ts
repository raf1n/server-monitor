import { createSlice } from "@reduxjs/toolkit";
import type { PayloadAction } from "@reduxjs/toolkit";
import type { ServerStats, MetricPoint, TimeRange } from "@/lib/types";
import { selectServer } from "@/features/servers/serversSlice";
import { appendPoint } from "./chart-points";
import { statsApi } from "./statsApi";

export interface StatsState {
  stats: ServerStats | null;
  chartHistory: MetricPoint[];
}

const initialState: StatsState = {
  stats: null,
  chartHistory: [],
};

const statsSlice = createSlice({
  name: "stats",
  initialState,
  reducers: {
    setStats(state, action: PayloadAction<ServerStats | null>) {
      state.stats = action.payload;
    },
    setChartHistory(state, action: PayloadAction<MetricPoint[]>) {
      state.chartHistory = action.payload;
    },
    appendToChartHistory(
      state,
      action: PayloadAction<{ point: MetricPoint; range: TimeRange }>,
    ) {
      state.chartHistory = appendPoint(
        state.chartHistory,
        action.payload.point,
        action.payload.range,
      );
    },
  },
  extraReducers: (builder) => {
    // Never show one server's numbers under another server's name.
    builder.addCase(selectServer, (state, action) => {
      if (state.stats?.serverId === action.payload) return;
      state.stats = null;
      state.chartHistory = [];
    });
    builder.addMatcher(statsApi.endpoints.getStatsHistory.matchFulfilled, (state, action) => {
      if (Array.isArray(action.payload)) {
        state.chartHistory = action.payload;
      }
    });
    builder.addMatcher(statsApi.endpoints.getLatestStats.matchFulfilled, (state, action) => {
      state.stats = action.payload;
    });
  },
});

export const { setStats, setChartHistory, appendToChartHistory } = statsSlice.actions;
export default statsSlice.reducer;
