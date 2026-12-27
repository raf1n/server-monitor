import { apiSlice } from "@/store/base-api";
import type { LogReply, LogRequest } from "@/lib/types";

const logsApi = apiSlice.injectEndpoints({
  endpoints: (build) => ({
    /** Ask again every few seconds: the agent sends the log for as long as someone asks. */
    getLog: build.query<{ reply: LogReply | null }, LogRequest & { serverId: string }>({
      query: ({ serverId, source, id }) => ({
        url: `/servers/${encodeURIComponent(serverId)}/logs`,
        method: "POST",
        body: { source, id },
      }),
      // Logs can hold private data, so they are gone as soon as the viewer is closed.
      keepUnusedDataFor: 0,
    }),
  }),
});

export const { useGetLogQuery } = logsApi;
