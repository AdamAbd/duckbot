import { Empty, InlineEmpty, Spinner } from "@duckbot/ui";
import type { UseQueryResult } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { RetryButton } from "../settings/parts";

export function LoadFailure({
  subject,
  description,
  icon,
  onRetry,
}: {
  subject: string;
  description?: string;
  icon?: ReactNode;
  onRetry: () => unknown;
}) {
  return (
    <InlineEmpty
      title={`Could not load ${subject}`}
      {...(description ? { description } : {})}
      icon={icon}
      tile={icon ? "muted" : false}
    >
      <RetryButton variant={icon ? "default" : "outline"} onRetry={onRetry} />
    </InlineEmpty>
  );
}

/**
 * Content from the server. A failed request is an error, never an empty list: `empty` shows only after a good answer.
 * Old content stays below the error.
 */
export function Loaded({
  queries,
  subject,
  empty,
  children,
}: {
  queries: ReadonlyArray<Pick<UseQueryResult, "data" | "isError" | "isPaused" | "refetch">>;
  subject: string;
  empty?: ReactNode;
  children?: ReactNode;
}) {
  const failed = queries.filter((q) => q.isError || q.isPaused);
  const ready = queries.every((q) => q.data !== undefined);
  return (
    <>
      {failed.length > 0 ? (
        <LoadFailure
          subject={subject}
          description="Check your connection, then try again."
          onRetry={() => Promise.all(failed.map((q) => q.refetch()))}
        />
      ) : ready ? (
        empty
      ) : (
        <Empty>
          <Spinner />
        </Empty>
      )}
      {ready ? children : null}
    </>
  );
}
