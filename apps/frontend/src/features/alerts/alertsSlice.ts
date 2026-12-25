import { createSlice } from "@reduxjs/toolkit";
import type { PayloadAction } from "@reduxjs/toolkit";
import type { AlertEvent } from "@/lib/types";
import { alertsApi } from "./alertsApi";

export interface AlertsState {
  alerts: AlertEvent[];
  alertsLoading: boolean;
  alertsError: string | null;
}

const initialState: AlertsState = {
  alerts: [],
  // Only until the first answer. Later refreshes happen in the background.
  alertsLoading: import.meta.env.VITE_API_URL !== undefined,
  alertsError: null,
};

const alertsSlice = createSlice({
  name: "alerts",
  initialState,
  reducers: {
    addAlert(state, action: PayloadAction<AlertEvent>) {
      // A refresh may have brought the same alert already.
      if (state.alerts.some((a) => a.id === action.payload.id)) return;
      state.alerts.unshift(action.payload);
    },
    setAlertAcknowledged(state, action: PayloadAction<string>) {
      const alert = state.alerts.find((a) => a.id === action.payload);
      if (alert) alert.acknowledged = true;
    },
    setAllAlertsAcknowledged(state) {
      state.alerts.forEach((a) => {
        a.acknowledged = true;
      });
    },
    clearAlertsError(state) {
      state.alertsError = null;
    },
  },
  extraReducers: (builder) => {
    builder
      .addMatcher(alertsApi.endpoints.listAlerts.matchPending, (state) => {
        state.alertsError = null;
      })
      .addMatcher(alertsApi.endpoints.listAlerts.matchFulfilled, (state, action) => {
        state.alerts = action.payload;
        state.alertsLoading = false;
      })
      .addMatcher(alertsApi.endpoints.listAlerts.matchRejected, (state, action) => {
        state.alertsLoading = false;
        state.alertsError = (action.error?.message as string) ?? "Failed to fetch alerts";
      });
  },
});

export const { addAlert, setAlertAcknowledged, setAllAlertsAcknowledged, clearAlertsError } =
  alertsSlice.actions;
export default alertsSlice.reducer;
