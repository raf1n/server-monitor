import { apiSlice } from "@/store/base-api";

export interface ApiKey {
  id: string;
  keyPrefix: string;
  serverId?: string;
  label?: string;
  revoked: boolean;
  lastUsedAt?: string;
  createdAt: string;
}

const apiKeysApi = apiSlice.injectEndpoints({
  endpoints: (build) => ({
    listApiKeys: build.query<ApiKey[], void>({
      query: () => "/api-keys",
      providesTags: ["ApiKeys"],
      keepUnusedDataFor: 0,
    }),
    createApiKey: build.mutation<{ key: string }, { serverId?: string; label?: string }>({
      query: (body) => ({ url: "/api-keys", method: "POST", body }),
      invalidatesTags: ["ApiKeys"],
    }),
    revokeApiKey: build.mutation<{ revoked: boolean }, string>({
      query: (id) => ({ url: `/api-keys/${id}/revoke`, method: "POST" }),
      invalidatesTags: ["ApiKeys"],
    }),
    deleteApiKey: build.mutation<void, string>({
      query: (id) => ({ url: `/api-keys/${id}`, method: "DELETE" }),
      invalidatesTags: ["ApiKeys"],
    }),
  }),
  overrideExisting: false,
});

export const {
  useListApiKeysQuery,
  useCreateApiKeyMutation,
  useRevokeApiKeyMutation,
  useDeleteApiKeyMutation,
} = apiKeysApi;
