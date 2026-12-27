import { EmptyState, RetryButton } from "../settings/parts";

export function LoadFailure({ subject, onRetry }: { subject: string; onRetry: () => unknown }) {
  return (
    <EmptyState title={`Could not load ${subject}`}>
      <RetryButton onRetry={onRetry} />
    </EmptyState>
  );
}
