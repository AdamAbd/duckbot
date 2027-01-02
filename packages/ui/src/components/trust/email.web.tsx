import { cn } from "../../lib/cn";
import { ThreadCard } from "../card/thread-card";
import { ApprovalDetails, ApprovalPending } from "./approval";
import { Button } from "../ui/button";
import { Spinner } from "../ui/spinner";
import type { EmailCardProps, EmailSendPreviewProps } from "./email.types";

/** Inbound email in a Bot chat. Read-only: no Approve or Deny. */
export function EmailCard({ meta, subject, route, preview, onShowEmail, className }: EmailCardProps) {
  return (
    <ThreadCard framed className={cn("wrap-anywhere", className)}>
      <div className="flex flex-col gap-0.5 px-3 pt-2.5 pb-3">
        <div className="text-xs text-muted-foreground">{meta}</div>
        <div className="font-semibold">{subject}</div>
        <div className="text-muted-foreground">{route}</div>
      </div>
      <div className="rounded-surface border border-border bg-raised p-3 shadow-solid-raised">
        <p className="line-clamp-4 whitespace-pre-wrap">{preview}</p>
      </div>
      {onShowEmail ? (
        <div className="p-2">
          <Button variant="ghost" onClick={onShowEmail}>
            Show email
          </Button>
        </div>
      ) : null}
    </ThreadCard>
  );
}

/**
 * The one 3-action card (documented exception): `Send`, `Deny`, then `Edit` (ghost).
 */
export function EmailSendPreview({
  meta,
  title,
  description,
  to,
  subject,
  body,
  details,
  state,
  edited,
  status = "pending",
  error,
  fixedInput,
  onEdit,
  onBodyChange,
  onCancel,
  onSave,
  onDeny,
  onSend,
  className,
}: EmailSendPreviewProps) {
  const editing = state === "edit";
  const busy = status !== "pending";
  return (
    <ThreadCard framed className={cn("wrap-anywhere", className)}>
      <div className="flex flex-col gap-0.5 px-3 pt-2.5 pb-3">
        {typeof meta === "string" ? <div className="text-xs text-muted-foreground">{meta}</div> : meta}
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1 font-semibold">{title}</div>
          {busy ? null : <ApprovalPending className="font-medium" />}
        </div>
        <div className="text-muted-foreground">{description}</div>
      </div>
      <div
        className={cn(
          "flex flex-col gap-1 rounded-surface border border-border bg-raised p-3 shadow-solid-raised",
          editing && "border-ring",
        )}
      >
        <p>To: {to}</p>
        <p className="text-muted-foreground">Subject: {subject}</p>
        {editing ? (
          <textarea
            aria-label="Email body"
            value={body}
            onChange={(e) => onBodyChange?.(e.target.value)}
            className="field-sizing-content resize-none bg-transparent text-muted-foreground outline-none"
          />
        ) : (
          <p className="whitespace-pre-wrap text-muted-foreground">{body}</p>
        )}
      </div>
      {details ? <ApprovalDetails details={details} /> : null}
      {state === "limit" ? <p className="text-destructive">Daily email limit reached. Send again tomorrow.</p> : null}
      {error ? (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      ) : null}
      {editing ? (
        <div className="flex flex-wrap items-center gap-2 p-2">
          <Button onClick={onSave}>Save</Button>
          <Button variant="outline" onClick={onCancel}>
            Cancel
          </Button>
          {edited ? <span className="text-muted-foreground">Edited by you</span> : null}
        </div>
      ) : busy ? (
        <div role="status" className="flex items-center gap-2 p-2 text-muted-foreground">
          <Spinner className="size-4" aria-hidden />
          {status === "denying" ? "Denying…" : "Sending…"}
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2 p-2">
          <Button onClick={onSend} disabled={state === "limit"}>
            {fixedInput ? "Approve send" : "Send"}
          </Button>
          <Button variant="outline" onClick={onDeny}>
            Deny
          </Button>
          {fixedInput ? null : (
            <Button className="ml-auto" variant="ghost" onClick={onEdit}>
              Edit
            </Button>
          )}
        </div>
      )}
    </ThreadCard>
  );
}
