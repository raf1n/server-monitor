import { apiSlice } from "@/store/base-api";
import type { ContainerStats, MetricPoint, PortInfo, ProcessInfo, ServerStats } from "@/lib/types";

export const statsApi = apiSlice.injectEndpoints({
  endpoints: (build) => ({
    getStatsHistory: build.query<MetricPoint[], { serverId: string; range: string }>({
      query: ({ serverId, range }) => `/servers/${serverId}/metrics?range=${range}`,
      providesTags: (_result, _error, { serverId }) => [{ type: "Stats", id: serverId }],
    }),
    getLatestStats: build.query<ServerStats, { serverId: string }>({
      query: ({ serverId }) => `/servers/${serverId}/metrics/latest`,
      providesTags: (_result, _error, { serverId }) => [{ type: "Stats", id: serverId }],
    }),
    getPorts: build.query<PortInfo[], { serverId: string }>({
      query: ({ serverId }) => `/servers/${serverId}/ports`,
      providesTags: (_result, _error, { serverId }) => [{ type: "Stats", id: serverId }],
    }),
    getProcesses: build.query<ProcessInfo[], { serverId: string }>({
      query: ({ serverId }) => `/servers/${serverId}/processes`,
      keepUnusedDataFor: 0,
    }),
    getContainers: build.query<ContainerStats[], { serverId: string }>({
      query: ({ serverId }) => `/servers/${serverId}/containers`,
      keepUnusedDataFor: 0,
    }),
  }),
  overrideExisting: false,
});

export const {
  useGetStatsHistoryQuery,
  useGetLatestStatsQuery,
  useGetPortsQuery,
  useGetProcessesQuery,
  useGetContainersQuery,
} = statsApi;
