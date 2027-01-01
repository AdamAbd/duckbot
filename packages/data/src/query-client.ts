import { focusManager, QueryClient } from "@tanstack/react-query";
import { ApiError } from "./client";

/** Never retry 401/403/404 responses: retrying unauthorized calls creates a 401 burst. */
export function shouldRetryQuery(failureCount: number, error: unknown): boolean {
  if (error instanceof ApiError && (error.status === 401 || error.status === 403 || error.status === 404)) {
    return false;
  }
  return failureCount < 3;
}

export const DEFAULT_STALE_MS = 5_000;

export function createQueryClient(surface?: "mobile") {
  const mobile = surface === "mobile";
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: DEFAULT_STALE_MS,
        refetchOnWindowFocus: mobile,
        refetchOnReconnect: mobile ? () => focusManager.isFocused() : true,
        retry: shouldRetryQuery,
      },
    },
  });
}
