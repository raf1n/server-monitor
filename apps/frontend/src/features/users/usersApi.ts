import { apiSlice } from "@/store/base-api";

export interface Profile {
  id: string;
  username: string;
  email?: string;
}

export interface UpdateProfileRequest {
  username?: string;
  email?: string;
  currentPassword?: string;
  newPassword?: string;
}

const usersApi = apiSlice.injectEndpoints({
  endpoints: (build) => ({
    getProfile: build.query<Profile, void>({
      query: () => "/users/me",
      providesTags: ["Profile"],
      keepUnusedDataFor: 0,
    }),
    updateProfile: build.mutation<Profile, UpdateProfileRequest>({
      query: (body) => ({ url: "/users/me", method: "PATCH", body }),
      invalidatesTags: (_result, error) => (error ? [] : ["Profile"]),
    }),
  }),
  overrideExisting: false,
});

export const { useGetProfileQuery, useUpdateProfileMutation } = usersApi;
