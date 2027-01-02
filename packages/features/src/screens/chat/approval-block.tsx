import { ApiError, useEmailSettings, useResolveApproval } from "@duckbot/data";
import { accountQuestion, effectiveApprovalStatus, routineCard } from "@duckbot/domain";
import { AppLogo, ApprovalCard, ApprovalPending, ApprovalResult, Box, EmailSendPreview, PLATFORM } from "@duckbot/ui";
import { useRef, useState, type ReactNode } from "react";
import { appLogo } from "../settings/catalog";
import { AccountCard } from "./account-card";
import { CreatedRoutineCard, NewRoutineCard } from "./routine-card";
import {
  approvalApp,
  approvalDescription,
  approvalResult,
  approvalRows,
  emailPreview,
  type ApprovalView,
  visibleText,
} from "./thread-model";

const web = (PLATFORM as string) === "web";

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

interface ApprovalBlockProps {
  bot: string;
  approval: ApprovalView;
  botName: string;
  busy: Busy;
  error?: string | null;
  /** Desk: the header of a Desk card. */
  meta?: ReactNode;
  onAnswer: (approved: boolean, answer?: Answer) => void;
  now: number;
}

/** Keep the status region mounted before the server answers. Screen readers can miss a new region with text. */
export function ApprovalBlock(props: ApprovalBlockProps) {
  const { approval, now } = props;
  const status = effectiveApprovalStatus(approval, new Date(now));
  const card = routineCard(approval);
  const answered = status === "denied" || (status === "approved" && !card);
  // Announce only a change to a visible card. An old Routine can already be gone on reload.
  const [pendingId] = useState(status === "pending" ? approval.id : null);
  let announcement: string | null = null;
  if (web && pendingId === approval.id) {
    if (status === "expired") announcement = `Approval expired. ${approvalResult({ ...approval, status })}`;
    if (status === "approved" && card) announcement = approvalResult(approval);
  }
  return (
    <>
      <Box role="status" className={answered ? undefined : web ? "sr-only" : "absolute size-0 overflow-hidden"}>
        {answered ? (
          <ApprovalResult
            result={status === "denied" || approval.closedBy ? "denied" : "approved"}
            label={approvalResult(approval)}
          />
        ) : (
          announcement
        )}
      </Box>
      {answered ? null : <RequestCard {...props} status={status} card={card} />}
    </>
  );
}

function RequestCard({
  bot,
  approval,
  botName,
  busy,
  error,
  meta,
  onAnswer,
  now,
  status,
  card,
}: ApprovalBlockProps & { status: ReturnType<typeof effectiveApprovalStatus>; card: ReturnType<typeof routineCard> }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const maybeEmail = status === "pending" && emailPreview(approval) !== null;
  // M8: Cloudflare Email Service `E_DAILY_LIMIT_EXCEEDED` today -> Send is disabled.
  const emailSettings = useEmailSettings({ enabled: maybeEmail });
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
        {...(approval.runId?.startsWith("run_live_") ? { fixedInput: true } : { onEdit: () => setEditing(true) })}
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
  const app = approvalApp(approval);
  const logo = app && appLogo(app.toolkit);
  return (
    <ApprovalCard
      icon={logo ? <AppLogo app={logo} /> : null}
      title={app && logo ? app.action : approval.summary}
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
