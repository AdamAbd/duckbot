import { cn } from "../../lib/cn";
import { Check, X } from "lucide-react";
import { CardActions, ThreadCard } from "../card/thread-card";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Spinner } from "../ui/spinner";
import type {
  ApprovalCardProps,
  ApprovalDetailsProps,
  ApprovalPendingProps,
  ApprovalResultProps,
  ApprovalStatus,
  DockedApprovalProps,
} from "./approval.types";

const EXPIRED_DESCRIPTION = "No answer in 24 hours, so the action did not run.";

function Sending({ status }: { status: ApprovalStatus }) {
  return (
    <div role="status" className="flex items-center gap-1.5 text-muted-foreground">
      <Spinner className="size-3" aria-hidden />
      {status === "denying" ? "Denying…" : "Approving…"}
    </div>
  );
}

/** Status line of an Approval that waits for the User. The same words on each screen. */
export function ApprovalPending({ detail, className }: ApprovalPendingProps) {
  return (
    <span className={cn("block text-xs font-semibold text-warning", className)}>
      {["Needs your Approval", detail].filter(Boolean).join(" · ")}
    </span>
  );
}

/** Every value of a request, never cut. The same rows in chat and on Desk. */
export function ApprovalDetails({ details }: ApprovalDetailsProps) {
  if (details.length === 0) return null;
  return (
    <div className="flex flex-col gap-1 rounded-surface border border-border bg-raised p-3 shadow-solid-raised">
      {details.map((d, i) =>
        d.code ? (
          <div key={`${i}:${d.label}`} className="flex flex-col gap-1">
            <span className="text-muted-foreground">{d.label}:</span>
            <pre
              // A long command scrolls inside the card: the keyboard must reach it.
              tabIndex={0}
              role="region"
              aria-label={d.label}
              className="max-h-80 overflow-y-auto rounded-sm font-mono whitespace-pre-wrap text-foreground outline-none [overflow-wrap:anywhere] focus-visible:ring-3 focus-visible:ring-ring/30"
            >
              {d.value}
            </pre>
          </div>
        ) : (
          <p
            key={`${i}:${d.label}`}
            className={cn("[overflow-wrap:anywhere]", i === 0 ? "text-foreground" : "text-muted-foreground")}
          >
            {d.label}: {d.value}
          </p>
        ),
      )}
    </div>
  );
}

/**
 * Approval request rendered from server data: what, where it goes, `Approve` and `Deny`.
 * It never shows itself approved: after a click the parent sets `approving`/`denying` and,
 * once `ApprovalStore` answers, replaces the card with `ApprovalResult`.
 */
export function ApprovalCard({
  title,
  icon,
  description,
  details,
  status,
  expiredDescription = EXPIRED_DESCRIPTION,
  error,
  onApprove,
  onDeny,
  className,
}: ApprovalCardProps) {
  const expired = status === "expired";
  const busy = status === "approving" || status === "denying";
  return (
    <ThreadCard framed className={className}>
      <div className="flex flex-col gap-1 px-3 pt-2.5 pb-3">
        <div className="flex flex-row items-center gap-2">
          {icon}
          <p className="min-w-0 flex-1 font-semibold wrap-anywhere">{title}</p>
          {status === "pending" ? <ApprovalPending /> : null}
          {expired ? <Badge variant="secondary">Expired</Badge> : null}
        </div>
        <p className="text-muted-foreground">{expired ? expiredDescription : description}</p>
      </div>
      {details ? <ApprovalDetails details={details} /> : null}
      {error && !expired ? (
        <p role="alert" className="px-3 pt-2 text-destructive">
          {error}
        </p>
      ) : null}
      {busy ? (
        <div className="flex min-h-12 items-center px-3">
          <Sending status={status} />
        </div>
      ) : null}
      {!expired && !busy ? (
        <CardActions
          className="p-2"
          primaryAction={{ label: "Approve", onAction: onApprove }}
          secondaryAction={{ label: "Deny", onAction: onDeny }}
        />
      ) : null}
    </ThreadCard>
  );
}

/** What an Approval Card turns into once the server answered: one muted line. */
export function ApprovalResult({ result, label, className }: ApprovalResultProps) {
  return (
    <div
      data-slot="approval-result"
      className={cn("flex min-h-5 items-start gap-1.5 text-sm text-muted-foreground", className)}
    >
      {result === "approved" ? (
        <Check className="mt-0.5 size-4 shrink-0" aria-hidden />
      ) : (
        <X className="mt-0.5 size-4 shrink-0" aria-hidden />
      )}
      {/* Wraps on narrow columns (1024 px with the Bot Panel open) instead of overlapping the next row. */}
      <span className="min-w-0 [overflow-wrap:anywhere]">
        {label ?? (result === "approved" ? "You approved" : "You denied")}
      </span>
    </div>
  );
}

/** Docks above the Composer when a pending Approval is out of view. Oldest item only. */
export function DockedApproval({
  meta,
  title,
  description,
  status = "pending",
  error,
  onShow,
  onApprove,
  onDeny,
  className,
}: DockedApprovalProps) {
  const busy = status === "approving" || status === "denying";
  return (
    <div
      data-slot="docked-approval"
      className={cn(
        "flex w-full flex-col gap-3 rounded-surface border border-border bg-card p-4 text-sm shadow-solid-card md:flex-row md:items-center",
        className,
      )}
    >
      <div className="flex min-w-0 flex-col md:flex-1">
        {busy ? null : <ApprovalPending detail={meta} />}
        <button
          type="button"
          onClick={onShow}
          className="w-fit max-w-full text-left font-medium wrap-anywhere outline-none hover:underline"
        >
          {title}
        </button>
        <span className="text-muted-foreground wrap-anywhere">{description}</span>
        {onApprove && onShow ? (
          <button
            type="button"
            onClick={onShow}
            className="w-fit text-left text-muted-foreground underline underline-offset-4 outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/30"
          >
            Show all values
          </button>
        ) : null}
        {error ? (
          <span role="alert" className="text-destructive">
            {error}
          </span>
        ) : null}
      </div>
      {busy ? (
        <Sending status={status} />
      ) : (
        <div className="flex shrink-0 gap-2">
          {onApprove ? <Button onClick={onApprove}>Approve</Button> : <Button onClick={onShow}>Show</Button>}
          <Button variant="outline" onClick={onDeny}>
            Deny
          </Button>
        </div>
      )}
    </div>
  );
}
