/**
 * Where the backend is. Empty means the same address as the dashboard, as in production.
 * `pnpm dev` serves the dashboard on its own port, so there the backend's usual port is used.
 */
export const API_URL: string =
  import.meta.env.VITE_API_URL ?? (import.meta.env.DEV ? "http://localhost:3300" : "");
export const SOCKET_URL: string = import.meta.env.VITE_SOCKET_URL ?? API_URL;
