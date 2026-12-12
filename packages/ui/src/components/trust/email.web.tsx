import { ThreadCard } from "../card/thread-card";
import { Button } from "../ui/button";
import { Spinner } from "../ui/spinner";
import type { EmailCardProps, EmailSendPreviewProps } from "./email.types";

/** Inbound email in a Bot chat. Read-only: no Approve or Deny. */
export function EmailCard({ meta, subject, route, preview, onShowEmail, className }: EmailCardProps) {
  return (
    <ThreadCard className={className} meta={meta} title={subject} description={route}>
      <p className="rounded-surface bg-muted px-3 py-3">{preview}</p>
      <div>
        <Button variant="ghost" onClick={onShowEmail}>
          Show email
        </Button>
      </div>
    </ThreadCard>
  );
}

/**
 * The one 3-action card (documented exception): `Edit` (ghost, left), `Deny` and `Send` (right).
 */
export function EmailSendPreview({
  title,
  description,
  to,
  subject,
  body,
  state,
  edited,
  status = "pending",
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
    <ThreadCard className={className} title={title} description={description}>
      <div
        className={
          editing
            ? "flex flex-col gap-1 rounded-surface border border-ring bg-muted px-3 py-3"
            : "flex flex-col gap-1 rounded-surface bg-muted px-3 py-3"
        }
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
      {state === "limit" ? <p className="text-destructive">Daily email limit reached. Send again tomorrow.</p> : null}
      {editing ? (
        <div className="flex items-center gap-2">
          <span className="flex-1 text-muted-foreground">{edited ? "Edited by you" : null}</span>
          <Button variant="outline" onClick={onCancel}>
            Cancel
          </Button>
          <Button onClick={onSave}>Save</Button>
        </div>
      ) : busy ? (
        <div role="status" className="flex items-center justify-end gap-2 text-muted-foreground">
          <Spinner className="size-4" aria-hidden />
          {status === "denying" ? "Denying…" : "Sending…"}
        </div>
      ) : (
        <div className="flex items-center gap-2">
          <div className="flex-1">
            <Button variant="ghost" onClick={onEdit}>
              Edit
            </Button>
          </div>
          <Button variant="outline" onClick={onDeny}>
            Deny
          </Button>
          <Button onClick={onSend} disabled={state === "limit"}>
            Send
          </Button>
        </div>
      )}
    </ThreadCard>
  );
}
