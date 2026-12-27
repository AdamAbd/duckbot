import { cn } from "../../lib/cn";
import { ArrowRight } from "lucide-react";
import { DuckAvatar } from "../brand/duck-avatar";
import { ThreadCard } from "../card/thread-card";
import { ApprovalDetails } from "../trust/approval";
import { Badge } from "../ui/badge";
import type { DeskCardKind, DeskCardProps } from "./desk-card.types";

const DEFAULT_LABELS = {
  "needs-you": ["Skip", "Run now"],
  done: ["Got it", "Open chat"],
  expired: ["Got it", "Open chat"],
  proposal: ["Deny", "Approve"],
  usage: ["Got it", "Change limit"],
} as const satisfies Record<DeskCardKind, readonly [string, string]>;

/** One Desk feed card. Content is plain data; the parent decides what each action does. */
export function DeskCard({
  kind,
  bot,
  character,
  source,
  title,
  body,
  field,
  change,
  details,
  secondaryAction,
  primaryAction,
  viewport = "desktop",
  className,
}: DeskCardProps) {
  const [secondaryLabel, primaryLabel] = DEFAULT_LABELS[kind];
  return (
    <ThreadCard
      className={cn(viewport === "mobile" ? "max-w-mobile-content" : "max-w-chat-column", className)}
      meta={
        <span className="mb-2 flex min-h-6 items-center gap-2">
          <DuckAvatar character={character} size={24} />
          <span className="max-w-1/2 shrink-0 truncate font-semibold text-foreground">{bot}</span>
          <span className="min-w-0 flex-1 text-right">{source}</span>
          {kind === "expired" ? <Badge variant="secondary">Expired</Badge> : null}
        </span>
      }
      titleSize="lg"
      quietActions={kind === "done" || kind === "expired"}
      title={title}
      description={kind === "proposal" ? undefined : body}
      secondaryAction={{ label: secondaryLabel, ...secondaryAction }}
      primaryAction={{ label: primaryLabel, ...primaryAction }}
    >
      {kind === "proposal" ? (
        <>
          {field && change ? (
            <div className="flex flex-col gap-1 rounded-surface bg-muted p-3">
              <span className="text-muted-foreground">{field}</span>
              <span className="flex items-center gap-2 text-foreground">
                {change.from}
                <ArrowRight className="size-4" aria-label="to" />
                {change.to}
              </span>
            </div>
          ) : null}
          {body ? <p className="text-muted-foreground">{body}</p> : null}
        </>
      ) : null}
      {details ? <ApprovalDetails details={details} /> : null}
    </ThreadCard>
  );
}
