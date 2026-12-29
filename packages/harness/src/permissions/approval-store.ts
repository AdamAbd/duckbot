import {
  accountQuestion,
  approvalExpiresAt,
  canonicalJson,
  effectiveApprovalStatus,
  isStricterClass,
  routineCard,
  type ActionClass,
  type Approval,
  type ApprovalClosedBy,
  type InterruptKind,
} from "@duckbot/domain";
import { approvals } from "@duckbot/db/bot-agent";
import { and, asc, eq, gt, isNotNull, isNull, lte, ne, or } from "drizzle-orm";
import type { DrizzleSqliteDODatabase } from "drizzle-orm/durable-sqlite";

/**
 * `ApprovalStore`: the server source of truth for Approvals (ADR 0002, ADR 0011). Cards render
 * from these rows only; a card shows "Approved" after `resolve()` returns the confirmed state.
 * One approval authorizes exactly one call with exactly the same input hash (`consume()`).
 *
 * The Policy Gate calls `consumeForToolCall()` before every `ask` call; `BotAgent` creates rows
 * from TanStack AI interrupts (`interruptId`, `toolCallId`) and continues the run once every
 * Approval of the run is resolved (`claimContinuation()`, one continuation only).
 *
 * Expiry: a read reports an Approval past its time as `expired`, and writes nothing. Only
 * `BotAgent.finishExpiry()` saves the expiry, with `expire()`, after its side effects. So a saved
 * `pending` past its time means that the side effects are not done.
 */

type Db = DrizzleSqliteDODatabase<Record<string, unknown>>;

export async function hashInput(input: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(canonicalJson(input));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export interface CreateApprovalInput {
  botId: string;
  threadId: string | null;
  runId: string | null;
  interruptId?: string | null;
  toolName: string;
  actionClass: ActionClass;
  summary: string;
  /** Must already be redacted of Secret values. */
  input: unknown;
  kind: InterruptKind;
  /** TanStack AI tool call the Approval gates. */
  toolCallId?: string | null;
  /** Background Run: the Approval waits on Desk (24 h) instead of a live chat card. */
  background?: boolean;
}

export class ApprovalNotFoundError extends Error {}
export class ApprovalStateError extends Error {}

export class ApprovalStore {
  constructor(
    private readonly db: Db,
    private readonly botId: string,
    private readonly now: () => Date = () => new Date(),
  ) {}

  private toDomain(row: typeof approvals.$inferSelect): Approval {
    const base = {
      id: row.id,
      botId: this.botId,
      threadId: row.threadId,
      runId: row.runId,
      toolName: row.toolName,
      actionClass: row.actionClass,
      summary: row.summary,
      input: JSON.parse(row.input) as unknown,
      inputHash: row.inputHash,
      kind: row.kind,
      status: row.status,
      createdAt: new Date(row.createdAt).toISOString(),
      expiresAt: new Date(row.expiresAt).toISOString(),
      resolvedAt: row.resolvedAt === null ? null : new Date(row.resolvedAt).toISOString(),
      ...(row.closedBy ? { closedBy: row.closedBy } : {}),
    } satisfies Approval;
    return { ...base, status: effectiveApprovalStatus(base, this.now()) };
  }

  async create(input: CreateApprovalInput): Promise<Approval> {
    const createdAt = this.now();
    const row = {
      id: `apr_${crypto.randomUUID()}`,
      threadId: input.threadId,
      runId: input.runId,
      interruptId: input.interruptId ?? null,
      toolName: input.toolName,
      actionClass: input.actionClass,
      summary: input.summary,
      input: canonicalJson(input.input),
      inputHash: await hashInput(input.input),
      kind: input.kind,
      status: "pending" as const,
      createdAt: createdAt.getTime(),
      expiresAt: approvalExpiresAt(createdAt).getTime(),
      resolvedAt: null,
      consumedAt: null,
      toolCallId: input.toolCallId ?? null,
      background: input.background ?? false,
      continuedAt: null,
      closedBy: null,
      deskStatus: "none" as const,
    };
    this.db.insert(approvals).values(row).run();
    return this.toDomain(row);
  }

  get(id: string): Approval | null {
    const row = this.db.select().from(approvals).where(eq(approvals.id, id)).get();
    return row ? this.toDomain(row) : null;
  }

  list(status?: Approval["status"]): Approval[] {
    const rows = this.db.select().from(approvals).all();
    return rows
      .map((r) => this.toDomain(r))
      .filter((a) => !status || a.status === status)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  /** Approvals that wait for the User now, oldest first. */
  open(): Array<Pick<typeof approvals.$inferSelect, "id" | "runId" | "threadId" | "background" | "expiresAt">> {
    return this.db
      .select({
        id: approvals.id,
        runId: approvals.runId,
        threadId: approvals.threadId,
        background: approvals.background,
        expiresAt: approvals.expiresAt,
      })
      .from(approvals)
      .where(and(eq(approvals.status, "pending"), gt(approvals.expiresAt, this.now().getTime())))
      .orderBy(asc(approvals.createdAt))
      .all();
  }

  /** Approvals past their time whose side effects are not done, oldest first. */
  due(): string[] {
    return this.db
      .select({ id: approvals.id })
      .from(approvals)
      .where(and(eq(approvals.status, "pending"), lte(approvals.expiresAt, this.now().getTime())))
      .orderBy(asc(approvals.createdAt))
      .all()
      .map((r) => r.id);
  }

  /** Approvals whose saved status Desk does not have, for example after a restart. */
  notOnDesk(): string[] {
    const behind = and(isNotNull(approvals.deskStatus), ne(approvals.deskStatus, approvals.status));
    const older = and(
      isNull(approvals.deskStatus),
      eq(approvals.status, "pending"),
      gt(approvals.expiresAt, this.now().getTime()),
    );
    return this.db
      .select({ id: approvals.id })
      .from(approvals)
      .where(or(behind, older))
      .all()
      .map((r) => r.id);
  }

  markOnDesk(id: string, deskStatus: Approval["status"]): void {
    this.db.update(approvals).set({ deskStatus }).where(eq(approvals.id, id)).run();
  }

  /** Save the expiry (= Deny) of an Approval past its time. True only for the first call. */
  expire(id: string): boolean {
    if (!this.due().includes(id)) return false;
    this.db
      .update(approvals)
      .set({ status: "expired", resolvedAt: this.now().getTime(), deskStatus: "expired" })
      .where(eq(approvals.id, id))
      .run();
    return true;
  }

  /** Repair only: saved expiries become `due()` again, so their side effects run. Reads do not change. */
  reopenExpired(): void {
    this.db.update(approvals).set({ status: "pending", resolvedAt: null }).where(eq(approvals.status, "expired")).run();
  }

  /**
   * Resolve once. Returns the confirmed server state. `commit` runs only for the first answer, in
   * the same write as this answer: when it throws, the Approval stays pending. It must not wait.
   */
  async resolve(id: string, approved: boolean, editedArgs?: unknown, commit?: () => void): Promise<Approval> {
    const edited =
      approved && editedArgs !== undefined
        ? { input: canonicalJson(editedArgs), inputHash: await hashInput(editedArgs) }
        : {};
    // No `await` from this check to the update: two answers at the same time cannot both pass.
    const current = this.get(id);
    if (!current) throw new ApprovalNotFoundError(id);
    if (current.status !== "pending") throw new ApprovalStateError(`Approval is ${current.status}`);
    commit?.();
    this.db
      .update(approvals)
      .set({ status: approved ? "approved" : "denied", resolvedAt: this.now().getTime(), ...edited })
      .where(eq(approvals.id, id))
      .run();
    return this.get(id)!;
  }

  /**
   * Authorize exactly one call: true only for an approved, unconsumed Approval whose input hash
   * matches. Marks it consumed so the same Approval never runs twice.
   */
  async consume(id: string, input: unknown): Promise<boolean> {
    const row = this.db.select().from(approvals).where(eq(approvals.id, id)).get();
    if (!row || row.status !== "approved" || row.closedBy || row.consumedAt !== null) return false;
    if (row.inputHash !== (await hashInput(input))) return false;
    this.db.update(approvals).set({ consumedAt: this.now().getTime() }).where(eq(approvals.id, id)).run();
    return true;
  }

  /**
   * Exactly-once check by TanStack tool call id (Policy Gate). `actionClass`: the class of the call
   * now. When it is stricter than the class that the User saw, the answer does not count.
   */
  async consumeForToolCall(toolCallId: string, input: unknown, actionClass?: ActionClass): Promise<boolean> {
    const row = this.byToolCall(toolCallId);
    if (row && actionClass && isStricterClass(actionClass, row.actionClass)) return false;
    return row ? this.consume(row.id, input) : false;
  }

  getRow(id: string): typeof approvals.$inferSelect | null {
    return this.db.select().from(approvals).where(eq(approvals.id, id)).get() ?? null;
  }

  byInterrupt(interruptId: string): typeof approvals.$inferSelect | null {
    return this.db.select().from(approvals).where(eq(approvals.interruptId, interruptId)).get() ?? null;
  }

  byToolCall(toolCallId: string): typeof approvals.$inferSelect | null {
    return this.db.select().from(approvals).where(eq(approvals.toolCallId, toolCallId)).get() ?? null;
  }

  rowsForRun(runId: string): Array<typeof approvals.$inferSelect> {
    return this.db.select().from(approvals).where(eq(approvals.runId, runId)).all();
  }

  /**
   * Claim the one continuation of a run. True only once, and only when no Approval of the run
   * is still pending. An Approval past its time is pending until `expire()`.
   */
  claimContinuation(runId: string): boolean {
    const rows = this.rowsForRun(runId);
    if (rows.length === 0 || rows.some((r) => r.status === "pending" || r.continuedAt !== null)) return false;
    const at = this.now().getTime();
    for (const r of rows) this.db.update(approvals).set({ continuedAt: at }).where(eq(approvals.id, r.id)).run();
    return true;
  }

  /**
   * Deny every pending Approval of a run (Stop, or a new message replaced the waiting turn). An
   * Approval past its time stays for `expire()`. The User did not select `Deny`: `closedBy` says why.
   */
  denyPendingForRun(runId: string, closedBy: ApprovalClosedBy): string[] {
    const rows = this.rowsForRun(runId).filter((r) => this.toDomain(r).status === "pending");
    const at = this.now().getTime();
    for (const r of rows) {
      this.db.update(approvals).set({ status: "denied", resolvedAt: at, closedBy }).where(eq(approvals.id, r.id)).run();
    }
    return rows.map((r) => r.id);
  }

  /** The User approved, but the action did not run: `closedBy` says why. The answer stays. */
  markNotRun(id: string, closedBy: ApprovalClosedBy): boolean {
    const row = this.getRow(id);
    if (row?.status !== "approved" || row.closedBy || row.consumedAt !== null) return false;
    this.db.update(approvals).set({ closedBy }).where(eq(approvals.id, id)).run();
    return true;
  }

  /**
   * `markNotRun()` for each approved call of a run that did not run. `past`: only the calls past their
   * time. Not for the Routine card in chat: its answer already saved the Routine. Not for `Which account?`:
   * its answer selects an account and runs nothing.
   */
  markCallsNotRun(runId: string, closedBy: ApprovalClosedBy, { past = false } = {}): string[] {
    return this.rowsForRun(runId)
      .filter(
        (r) =>
          !routineCard(this.toDomain(r)) &&
          !accountQuestion(this.toDomain(r)) &&
          (!past || r.expiresAt <= this.now().getTime()),
      )
      .filter((r) => this.markNotRun(r.id, closedBy))
      .map((r) => r.id);
  }
}
