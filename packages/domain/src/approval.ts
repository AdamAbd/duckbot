import { z } from "zod";
import { DAY_MS } from "./clock";
import { Id, Timestamp } from "./ids";
import { ActionClass } from "./policy";
import { MAX_ROUTINE_CHOICES } from "./proactivity";

/** Unresolved Approvals expire after 24 hours and count as Deny. */
export const APPROVAL_TTL_MS = DAY_MS;

/** TanStack AI interrupt kinds the Approval filter must accept (chat.md "Approvals and Interrupts"). */
export const InterruptKind = z.enum(["server-tool-approval", "generic", "tool-approval"]);
export type InterruptKind = z.infer<typeof InterruptKind>;

export const ApprovalStatus = z.enum(["pending", "approved", "denied", "expired"]);
export type ApprovalStatus = z.infer<typeof ApprovalStatus>;

/**
 * What closed an Approval when the answer of the User did not. With `denied`: the User did not select
 * `Deny`. With `approved`: the User approved, and the action did not run because of this.
 */
export const ApprovalClosedBy = z.enum([
  /** The User sent a new message in the chat that waited. */
  "message",
  /** The User stopped the work. */
  "stop",
  /** The work ended before the answer. */
  "ended",
  /** The `Approve` could reach the work only after 24 hours, so the work got Deny. */
  "late",
]);
export type ApprovalClosedBy = z.infer<typeof ApprovalClosedBy>;

/**
 * One request to authorize exactly one action with exactly these inputs. The server
 * `ApprovalStore` is the only source of truth; a card shows "Approved" only after it confirms.
 */
export const Approval = z.object({
  id: Id,
  botId: Id,
  threadId: Id.nullable(),
  runId: Id.nullable(),
  toolName: z.string().min(1),
  actionClass: ActionClass,
  /** Plain-words summary for the card. Never contains Secret values. */
  summary: z.string().max(500),
  input: z.unknown(),
  /** Hash of the canonical input JSON. Approval authorizes only a call with the same hash. */
  inputHash: z.string().min(1),
  kind: InterruptKind,
  status: ApprovalStatus,
  createdAt: Timestamp,
  expiresAt: Timestamp,
  resolvedAt: Timestamp.nullable(),
  /** Absent: the answer of the User counts, or nobody answered. */
  closedBy: ApprovalClosedBy.optional(),
});
export type Approval = z.infer<typeof Approval>;

export const ResolveApprovalInput = z.object({
  approved: z.boolean(),
  /** Edited arguments (for example, email send-preview `Edit`). Re-hashed on the server. */
  editedArgs: z.unknown().optional(),
  /** Routine card in chat: index of the selected time in `choices` of the card. Default: the first proposal. */
  choice: z
    .number()
    .int()
    .min(0)
    .max(MAX_ROUTINE_CHOICES - 1)
    .optional(),
  /** `Which account?`: the ID of the App Account that the User selected. */
  account: z.string().min(1).max(64).optional(),
});
export type ResolveApprovalInput = z.infer<typeof ResolveApprovalInput>;

export function approvalExpiresAt(createdAt: Date): Date {
  return new Date(createdAt.getTime() + APPROVAL_TTL_MS);
}

/** Effective status at `now`: a pending Approval past its expiry is `expired` (= Deny). */
export function effectiveApprovalStatus(approval: Pick<Approval, "status" | "expiresAt">, now: Date): ApprovalStatus {
  if (approval.status === "pending" && now.getTime() >= new Date(approval.expiresAt).getTime()) {
    return "expired";
  }
  return approval.status;
}

/** Canonical JSON (sorted keys) so the same input always hashes the same way. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value ?? null);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
}
