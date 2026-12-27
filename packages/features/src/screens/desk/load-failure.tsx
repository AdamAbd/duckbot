import { InlineEmpty } from "@duckbot/ui";
import { RetryButton } from "../settings/parts";

export function LoadFailure({ subject, onRetry }: { subject: string; onRetry: () => unknown }) {
  return (
    <InlineEmpty title={`Could not load ${subject}`}>
      <RetryButton onRetry={onRetry} />
    </InlineEmpty>
  );
}
