import { InlineEmpty } from "@duckbot/ui";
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
      tile={Boolean(icon)}
    >
      <RetryButton variant={icon ? "default" : "outline"} onRetry={onRetry} />
    </InlineEmpty>
  );
}
