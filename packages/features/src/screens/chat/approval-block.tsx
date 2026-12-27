import { ApiError, useEmailSettings, useResolveApproval } from "@duckbot/data";
import { effectiveApprovalStatus, isRoutineChange } from "@duckbot/domain";
import { ApprovalCard, ApprovalResult, EmailSendPreview } from "@duckbot/ui";
import { useRef, useState } from "react";
import { toast } from "@duckbot/ui";
import { approvalDescription, approvalDetails, emailPreview, routineDetails, type ApprovalView } from "./thread-model";

type Busy = "approving" | "denying" | null;

/** Resolve through REST; the card changes only when the server confirms (ADR 0011). */
export function useApprovalActions(bot: string) {
  const resolve = useResolveApproval(bot);
  const pending = useRef(new Set<string>());
  const [busy, setBusy] = useState<Record<string, Busy>>({});
  const answer = (id: string, approved: boolean, editedArgs?: unknown) => {
    if (pending.current.has(id)) return;
    pending.current.add(id);
    setBusy((b) => ({ ...b, [id]: approved ? "approving" : "denying" }));
    void resolve
      .mutateAsync({ id, approved, ...(editedArgs !== undefined ? { editedArgs } : {}) })
      .catch((error: unknown) =>
        toast.error(
          error instanceof ApiError && error.status === 409
            ? "This was already answered."
            : "Couldn't send your answer. Try again.",
        ),
      )
      .finally(() => {
        pending.current.delete(id);
        setBusy((b) => ({ ...b, [id]: null }));
      });
  };
  return { busy, answer };
}

/** Inline Approval card, result row, or expired card (lane C1–C4, C8). */
export function ApprovalBlock({
  approval,
  botName,
  busy,
  onAnswer,
  now,
}: {
  approval: ApprovalView;
  botName: string;
  busy: Busy;
  onAnswer: (approved: boolean, editedArgs?: unknown) => void;
  now: number;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const status = effectiveApprovalStatus(approval, new Date(now));
  const maybeEmail = status === "pending" && emailPreview(approval) !== null;
  // M8: Cloudflare Email Service `E_DAILY_LIMIT_EXCEEDED` today -> Send is disabled.
  const emailSettings = useEmailSettings({ enabled: maybeEmail });
  if (status === "approved") return <ApprovalResult result="approved" label={`You approved · ${approval.summary}`} />;
  const routine = isRoutineChange(approval.toolName);
  if (status === "denied")
    return <ApprovalResult result="denied" {...(routine ? { label: "You denied · Nothing changed" } : {})} />;
  const description = approvalDescription(botName, approval);
  const email = status === "pending" ? emailPreview(approval) : null;
  if (email) {
    const body = draft ?? email.body;
    return (
      <EmailSendPreview
        title={approval.summary}
        description={description}
        to={email.to}
        subject={email.subject}
        body={body}
        state={editing ? "edit" : emailSettings.data?.dailyLimitReached ? "limit" : "preview"}
        edited={draft !== null && draft !== email.body}
        status={busy === "approving" ? "sending" : busy === "denying" ? "denying" : "pending"}
        onEdit={() => setEditing(true)}
        onBodyChange={setDraft}
        onCancel={() => {
          setDraft(null);
          setEditing(false);
        }}
        onSave={() => setEditing(false)}
        onDeny={() => onAnswer(false)}
        onSend={() =>
          onAnswer(
            true,
            draft !== null && draft !== email.body
              ? { ...(approval.input as Record<string, unknown>), [email.bodyKey]: draft }
              : undefined,
          )
        }
      />
    );
  }
  return (
    <ApprovalCard
      title={approval.summary}
      description={description}
      details={routine ? routineDetails(approval.input) : approvalDetails(approval.input)}
      status={status === "expired" ? "expired" : (busy ?? "pending")}
      onApprove={() => onAnswer(true)}
      onDeny={() => onAnswer(false)}
    />
  );
}
