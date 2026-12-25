import { apiSlice } from "@/store/base-api";

const settingsApi = apiSlice.injectEndpoints({
  endpoints: (build) => ({
    getSettings: build.query<Record<string, string>, string | void>({
      query: (serverId) => {
        const params = serverId ? `?serverId=${serverId}` : "";
        return `/settings${params}`;
      },
      providesTags: ["Settings"],
    }),
    saveSettings: build.mutation<
      { success: boolean },
      { settings: Record<string, string>; serverId?: string }
    >({
      query: ({ settings, serverId }) => ({
        url: "/settings/bulk",
        method: "PUT",
        body: { settings, serverId },
      }),
      invalidatesTags: ["Settings"],
    }),
    testNotification: build.mutation<
      { success: boolean; error?: string },
      { type: string; destination: string; botToken?: string; serverId?: string }
    >({
      query: (body) => ({ url: "/notifications/test", method: "POST", body }),
    }),
  }),
  overrideExisting: false,
});

export const { useGetSettingsQuery, useSaveSettingsMutation, useTestNotificationMutation } =
  settingsApi;
