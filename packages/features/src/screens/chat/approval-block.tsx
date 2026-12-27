import { ApiError, useEmailSettings, useResolveApproval } from "@duckbot/data";
import { effectiveApprovalStatus, isRoutineChange, routineCard } from "@duckbot/domain";
import { ApprovalCard, ApprovalResult, EmailSendPreview } from "@duckbot/ui";
import { useRef, useState } from "react";
import { toast } from "@duckbot/ui";
import { CreatedRoutineCard, NewRoutineCard } from "./routine-card";
import {
  approvalDescription,
  approvalDetails,
  codingDetails,
  emailPreview,
  routineDetails,
  type ApprovalView,
} from "./thread-model";

type Busy = "approving" | "denying" | null;
/** `choice`: the selected time of a Routine card. */
type Answer = { editedArgs?: unknown; choice?: number };

/** Resolve through REST; the card changes only when the server confirms (ADR 0011). */
export function useApprovalActions(bot: string) {
  const resolve = useResolveApproval(bot);
  const pending = useRef(new Set<string>());
  const [busy, setBusy] = useState<Record<string, Busy>>({});
  /** Errors that the card itself shows. */
  const [errors, setErrors] = useState<Record<string, string | null>>({});
  const answer = (id: string, approved: boolean, { editedArgs, choice }: Answer = {}) => {
    if (pending.current.has(id)) return;
    pending.current.add(id);
    setErrors((e) => ({ ...e, [id]: null }));
    setBusy((b) => ({ ...b, [id]: approved ? "approving" : "denying" }));
    void resolve
      .mutateAsync({
        id,
        approved,
        ...(editedArgs !== undefined ? { editedArgs } : {}),
        ...(choice !== undefined ? { choice } : {}),
      })
      .catch((error: unknown) => {
        if (choice !== undefined) {
          const message =
            error instanceof ApiError && error.status < 500
              ? error.message
              : "Could not confirm that the Routine was created. Try again.";
          setErrors((e) => ({ ...e, [id]: message }));
          return;
        }
        toast.error(
          error instanceof ApiError && error.status === 409
            ? "This was already answered."
            : "Couldn't send your answer. Try again.",
        );
      })
      .finally(() => {
        pending.current.delete(id);
        setBusy((b) => ({ ...b, [id]: null }));
      });
  };
  return { busy, errors, answer };
}

/** Inline Approval card, result row, or expired card (lane C1–C4, C8). */
export function ApprovalBlock({
  bot,
  approval,
  botName,
  busy,
  error,
  onAnswer,
  now,
}: {
  bot: string;
  approval: ApprovalView;
  botName: string;
  busy: Busy;
  error?: string | null;
  onAnswer: (approved: boolean, answer?: Answer) => void;
  now: number;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const status = effectiveApprovalStatus(approval, new Date(now));
  const maybeEmail = status === "pending" && emailPreview(approval) !== null;
  // M8: Cloudflare Email Service `E_DAILY_LIMIT_EXCEEDED` today -> Send is disabled.
  const emailSettings = useEmailSettings({ enabled: maybeEmail });
  const card = routineCard(approval);
  if (card && status === "approved") return <CreatedRoutineCard bot={bot} approvalId={approval.id} card={card} />;
  if (card && status === "denied") return <ApprovalResult result="denied" label="No Routine was created" />;
  if (card)
    return (
      <NewRoutineCard
        card={card}
        expired={status === "expired"}
        busy={busy}
        error={error ?? null}
        now={now}
        onCreate={(choice) => onAnswer(true, { choice })}
        onCancel={() => onAnswer(false)}
      />
    );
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
              ? { editedArgs: { ...(approval.input as Record<string, unknown>), [email.bodyKey]: draft } }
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
      details={
        routine
          ? routineDetails(approval.input)
          : approval.toolName === "coding_agent"
            ? codingDetails(approval)
            : approvalDetails(approval.input)
      }
      status={status === "expired" ? "expired" : (busy ?? "pending")}
      onApprove={() => onAnswer(true)}
      onDeny={() => onAnswer(false)}
    />
  );
}
