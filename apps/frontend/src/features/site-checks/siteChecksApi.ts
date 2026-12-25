import { apiSlice } from "@/store/base-api";

export interface SiteCheck {
  id: string;
  url: string;
  status: "pending" | "up" | "down";
  error: string | null;
  responseMs: number | null;
  checkedAt: string | null;
  downSince: string | null;
  certExpiresAt: string | null;
}

const siteChecksApi = apiSlice.injectEndpoints({
  endpoints: (build) => ({
    listSiteChecks: build.query<SiteCheck[], void>({
      query: () => "/site-checks",
      providesTags: ["SiteChecks"],
    }),
    addSiteCheck: build.mutation<SiteCheck, string>({
      query: (url) => ({ url: "/site-checks", method: "POST", body: { url } }),
      invalidatesTags: ["SiteChecks"],
    }),
    removeSiteCheck: build.mutation<void, string>({
      query: (id) => ({ url: `/site-checks/${id}`, method: "DELETE" }),
      invalidatesTags: ["SiteChecks"],
    }),
  }),
});

export const { useListSiteChecksQuery, useAddSiteCheckMutation, useRemoveSiteCheckMutation } =
  siteChecksApi;
