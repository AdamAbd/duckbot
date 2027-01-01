import { focusManager, QueryClient } from "@tanstack/react-query";
import { queryKeys } from "./query-keys";
import { ApiError } from "./client";

/** Never retry 401/403/404 responses: retrying unauthorized calls creates a 401 burst. */
export function shouldRetryQuery(failureCount: number, error: unknown): boolean {
  if (error instanceof ApiError && (error.status === 401 || error.status === 403 || error.status === 404)) {
    return false;
  }
  return failureCount < 3;
}

export function createQueryClient(surface?: "mobile") {
  const mobile = surface === "mobile";
  const client = new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 5_000,
        refetchOnWindowFocus: mobile,
        refetchOnReconnect: mobile ? () => focusManager.isFocused() : true,
        retry: shouldRetryQuery,
      },
    },
  });
  if (!mobile) {
    client.setQueryDefaults(queryKeys.me, {
      networkMode: "always",
      refetchOnWindowFocus: "always",
      refetchOnReconnect: "always",
    });
  }
  return client;
}
