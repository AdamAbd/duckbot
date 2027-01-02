import { focusManager, QueryClient, type Query } from "@tanstack/react-query";
import { ApiError } from "./client";

/** Never retry 401/403/404 responses: retrying unauthorized calls creates a 401 burst. */
export function shouldRetryQuery(failureCount: number, error: unknown): boolean {
  if (error instanceof ApiError && (error.status === 401 || error.status === 403 || error.status === 404)) {
    return false;
  }
  return failureCount < 3;
}

export const DEFAULT_STALE_MS = 5_000;

// A longer freshness time must not delay a check on mobile focus or network recovery.
function onReturn(query: Query) {
  return query.meta?.["refreshOnReturn"] && Date.now() - query.state.dataUpdatedAt >= DEFAULT_STALE_MS
    ? ("always" as const)
    : true;
}

export function createQueryClient(surface?: "mobile") {
  const mobile = surface === "mobile";
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: DEFAULT_STALE_MS,
        refetchOnWindowFocus: mobile ? onReturn : false,
        refetchOnReconnect: (query) => (!mobile || focusManager.isFocused()) && onReturn(query),
        retry: shouldRetryQuery,
      },
    },
  });
}
