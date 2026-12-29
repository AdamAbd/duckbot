import { ApiError, useEmailSettings, useResolveApproval } from "@duckbot/data";
import { accountQuestion, effectiveApprovalStatus, routineCard } from "@duckbot/domain";
import { ApprovalCard, ApprovalPending, ApprovalResult, EmailSendPreview } from "@duckbot/ui";
import { useRef, useState, type ReactNode } from "react";
import { AccountCard } from "./account-card";
import { CreatedRoutineCard, NewRoutineCard } from "./routine-card";
import {
  approvalDescription,
  approvalResult,
  approvalRows,
  emailPreview,
  type ApprovalView,
  visibleText,
} from "./thread-model";

type Busy = "approving" | "denying" | null;
/** `choice`: the selected time of a Routine card. `account`: the selected App Account. */
type Answer = { editedArgs?: unknown; choice?: number; account?: string };

/**
 * Resolve through REST; the card changes only when the server confirms (ADR 0011). After an error the
 * card stays open and shows the text from `errors`.
 */
export function useApprovalActions(bot: string, options?: Parameters<typeof useResolveApproval>[1]) {
  const resolve = useResolveApproval(bot, options);
  const pending = useRef(new Set<string>());
  const [busy, setBusy] = useState<Record<string, Busy>>({});
  const [errors, setErrors] = useState<Record<string, string | null>>({});
  const answer = (id: string, approved: boolean, { editedArgs, choice, account }: Answer = {}) => {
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
        ...(account !== undefined ? { account } : {}),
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
        const message =
          error instanceof ApiError && error.status === 409
            ? "This was already answered."
            : // The server refused this Approve and says why, for example an App that is not connected.
              error instanceof ApiError && error.status === 400
              ? error.message
              : "Couldn't send your answer. Try again.";
        setErrors((e) => ({ ...e, [id]: message }));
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
  meta,
  onAnswer,
  now,
}: {
  bot: string;
  approval: ApprovalView;
  botName: string;
  busy: Busy;
  error?: string | null;
  /** Desk: the header of a Desk card. */
  meta?: ReactNode;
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
  const question = accountQuestion(approval);
  if (question && (status === "pending" || status === "expired"))
    return (
      <AccountCard
        approval={approval}
        question={question}
        meta={meta}
        expired={status === "expired"}
        busy={busy !== null}
        error={error ?? null}
        onChoose={(account) => onAnswer(true, { account })}
      />
    );
  if (status === "denied") return <ApprovalResult result="denied" label={approvalResult(approval)} />;
  if (card)
    return (
      <NewRoutineCard
        meta={
          <>
            {meta}
            {busy ? null : <ApprovalPending />}
          </>
        }
        card={card}
        expired={status === "expired"}
        busy={busy}
        error={error ?? null}
        now={now}
        onCreate={(choice) => onAnswer(true, { choice })}
        onCancel={() => onAnswer(false)}
      />
    );
  if (status === "approved")
    return <ApprovalResult result={approval.closedBy ? "denied" : "approved"} label={approvalResult(approval)} />;
  const description = approvalDescription(botName, approval);
  const email = status === "pending" ? emailPreview(approval) : null;
  if (email) {
    const body = draft ?? email.body;
    return (
      <EmailSendPreview
        meta={meta}
        title={approval.summary}
        description={description}
        to={email.to}
        subject={email.subject}
        // Like every value on the card, hidden characters show as codes. The editor has the real text.
        body={editing ? body : visibleText(body.replace(/\r\n/g, "\n"))}
        details={email.details}
        state={editing ? "edit" : emailSettings.data?.dailyLimitReached ? "limit" : "preview"}
        edited={draft !== null && draft !== email.body}
        status={busy === "approving" ? "sending" : busy === "denying" ? "denying" : "pending"}
        {...(error ? { error } : {})}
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
      details={approvalRows(approval, botName)}
      expiredDescription={approvalResult({ ...approval, status: "expired" })}
      status={status === "expired" ? "expired" : (busy ?? "pending")}
      {...(error ? { error } : {})}
      onApprove={() => onAnswer(true)}
      onDeny={() => onAnswer(false)}
    />
  );
}
