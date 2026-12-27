import { apiSlice } from "@/store/base-api";
import type { ServerInfo } from "@/lib/types";

export const serversApi = apiSlice.injectEndpoints({
  endpoints: (build) => ({
    getServers: build.query<ServerInfo[], void>({
      query: () => "/servers",
      providesTags: ["Servers"],
    }),
    updateServer: build.mutation<void, { id: string; label?: string; disabled?: boolean }>({
      query: ({ id, ...body }) => ({
        url: `/servers/${encodeURIComponent(id)}`,
        method: "PATCH",
        body,
      }),
      invalidatesTags: ["Servers"],
    }),
    deleteServer: build.mutation<void, string>({
      query: (id) => ({ url: `/servers/${encodeURIComponent(id)}`, method: "DELETE" }),
      invalidatesTags: ["Servers", "Alerts", "ApiKeys"],
    }),
  }),
  overrideExisting: false,
});

export const { useGetServersQuery, useUpdateServerMutation, useDeleteServerMutation } = serversApi;
