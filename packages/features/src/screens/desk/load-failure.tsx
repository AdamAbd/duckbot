import { Button } from "@duckbot/ui";
import { EmptyState } from "../settings/parts";

export function LoadFailure({ subject, onRetry }: { subject: string; onRetry: () => void }) {
  return (
    <EmptyState title={`Could not load ${subject}`}>
      <Button variant="outline" onClick={onRetry}>
        Try again
      </Button>
    </EmptyState>
  );
}
