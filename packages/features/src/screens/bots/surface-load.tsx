import { ApiError } from "@duckbot/data";
import { Box, Empty, EmptyDescription, EmptyHeader, EmptyTitle, ThreadCard } from "@duckbot/ui";
import { RetryButton } from "../settings/parts";

const CHECK = "Check your connection and try again.";

interface LoadQuery {
  data: unknown;
  error: unknown;
  fetchStatus: "fetching" | "paused" | "idle";
  refetch: () => unknown;
}

/**
 * Load state of a Group, a Channel, or a Thread. Only a 404 is `missing`. A request that waits for
 * the network (`paused`) has no error yet, but the User must see that the load did not work.
 */
export function surfaceLoad(query: LoadQuery): "missing" | "failed" | "loading" | "ready" {
  if (query.error instanceof ApiError && query.error.status === 404) return "missing";
  if (query.error || query.fetchStatus === "paused") return "failed";
  return query.data === undefined ? "loading" : "ready";
}

/** Nothing loaded: the error is in the center of the conversation (Figma D0703A, D0703C). */
export function SurfaceLoadError({ subject, onRetry }: { subject: string; onRetry: () => unknown }) {
  return (
    <Empty role="alert" className="h-full">
      <EmptyHeader>
        <EmptyTitle className="font-semibold">{`Could not load this ${subject}`}</EmptyTitle>
        <EmptyDescription>{CHECK}</EmptyDescription>
      </EmptyHeader>
      <RetryButton label="Retry" onRetry={onRetry} />
    </Empty>
  );
}

/** A refresh failed: the saved messages stay below this card. */
export function SurfaceRefreshError({ onRetry, className }: { onRetry: () => unknown; className?: string }) {
  return (
    <Box role="alert" className={className}>
      <ThreadCard
        title="Could not load new messages"
        description={CHECK}
        footer={
          <Box className="flex flex-row">
            <RetryButton label="Retry" onRetry={onRetry} />
          </Box>
        }
      />
    </Box>
  );
}
