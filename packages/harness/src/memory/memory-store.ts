import {
  addDays,
  fromLocal,
  isProposalBlocked,
  localDayKey,
  type ActivityDayView,
  type ActivityKind,
  type ActivityLogEntry,
  type Approval,
  type Clock,
  type LongTermMemoryEntry,
  type MemoryChangelogEntry,
  type MemoryExport,
  type ProfileEntry,
  type ProfileProposal,
} from "@duckbot/domain";
import { activityLog, longTermMemory, memoryChangelog, profileEntries, profileProposals } from "@duckbot/db/bot-agent";
import { and, asc, desc, eq, gte, inArray, isNull, like, lt, or, sql } from "drizzle-orm";
import type { DrizzleSqliteDODatabase } from "drizzle-orm/durable-sqlite";
import type { MemoryIndex } from "./vector-index";

/**
 * Memory component (harness.md §3): Profile, Profile Proposals, Activity Log, Long-term Memory,
 * and the Memory Changelog with one-click undo. Every write passes `redact` first, so Secret
 * values never enter Memory (ADR 0008). Memory text is User content: never log it.
 */

type Db = DrizzleSqliteDODatabase<Record<string, unknown>>;
type Source = "remember" | "dreaming" | "user";

export class MemoryConflictError extends Error {
  constructor(message: string) {
    super(`[conflict] ${message}`);
    this.name = "MemoryConflictError";
  }
}

export class MemoryNotFoundError extends Error {
  constructor() {
    super("[not_found] Not found");
    this.name = "MemoryNotFoundError";
  }
}

/** Common Secret shapes, removed even when no ledger saw them (defense in depth). */
const LIKELY_SECRET =
  /\b(?:sk-[A-Za-z0-9_-]{16,}|sk_(?:live|test)_[A-Za-z0-9]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|xox[abpr]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{30,}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})\b/g;

export function redactLikelySecrets(text: string): string {
  return text.replace(LIKELY_SECRET, "[redacted]");
}

export interface MemoryStoreOptions {
  db: Db;
  botId: string;
  index: MemoryIndex;
  clock: Clock;
  /** Ledger redaction of the current turn (or identity). Applied before every write. */
  redact?: (text: string) => string;
  /** State of an Approval now, for its Activity Log entry. */
  approval?: (id: string) => Pick<Approval, "status" | "closedBy"> | null;
}

const APPROVAL_ENTRY = "act_apr_";

function approvalDetail(approval: Pick<Approval, "status" | "closedBy"> | null | undefined): string {
  switch (approval?.status) {
    case "pending":
      return "Needs your Approval";
    case "approved":
      // The User approved, and the action did not run, for example after Stop.
      return approval.closedBy ? "Approved · Not done" : "Approved";
    case "denied":
      return approval.closedBy ? "Not approved" : "You denied";
    case "expired":
      return "Expired";
    default:
      return "Approval";
  }
}

function startOfDay(day: string, timezone: string, plusDays = 0): number {
  const [year, month, date] = day.split("-").map(Number) as [number, number, number];
  return fromLocal({ ...addDays({ year, month, day: date }, plusDays), hour: 0, minute: 0 }, timezone).getTime();
}

const onDay = (day: string, timezone: string) =>
  and(gte(activityLog.createdAt, startOfDay(day, timezone)), lt(activityLog.createdAt, startOfDay(day, timezone, 1)));

export class MemoryStore {
  private readonly db: Db;
  private readonly botId: string;
  private readonly index: MemoryIndex;
  private readonly clock: Clock;
  private readonly redactFn: (text: string) => string;
  private readonly approval: MemoryStoreOptions["approval"];

  constructor(options: MemoryStoreOptions) {
    this.db = options.db;
    this.botId = options.botId;
    this.index = options.index;
    this.clock = options.clock;
    this.redactFn = options.redact ?? ((t) => t);
    this.approval = options.approval;
  }

  /**
   * The same store with another turn's ledger added. It keeps this store's redaction (the User's
   * Vault values), so a tool write is scrubbed as much as a REST write (D4).
   */
  withRedaction(redact: (text: string) => string): MemoryStore {
    const base = this.redactFn;
    return new MemoryStore({
      db: this.db,
      botId: this.botId,
      index: this.index,
      clock: this.clock,
      redact: (t) => redact(base(t)),
      ...(this.approval ? { approval: this.approval } : {}),
    });
  }

  private clean(text: string): string {
    return redactLikelySecrets(this.redactFn(text)).trim();
  }

  private nowMs(): number {
    return this.clock.now().getTime();
  }

  private iso(ms: number): string {
    return new Date(ms).toISOString();
  }

  // ------------------------------------------------------------------- Profile

  profile(): ProfileEntry[] {
    return this.db
      .select()
      .from(profileEntries)
      .orderBy(asc(profileEntries.key))
      .all()
      .map((r) => ({ key: r.key, value: r.value, updatedAt: this.iso(r.updatedAt) }));
  }

  /** Write (or remove) one Profile key and record the change. Returns null when nothing changed. */
  setProfile(
    key: string,
    value: string | null,
    reason: string,
    source: Source,
    runId: string | null = null,
  ): MemoryChangelogEntry | null {
    const cleanKey = this.clean(key).slice(0, 80);
    const cleanValue = value === null ? null : this.clean(value).slice(0, 2000);
    if (!cleanKey || cleanValue === "") return null;
    const current = this.db.select().from(profileEntries).where(eq(profileEntries.key, cleanKey)).get();
    const before = current?.value ?? null;
    if (before === cleanValue) return null;
    const now = this.nowMs();
    if (cleanValue === null) {
      this.db.delete(profileEntries).where(eq(profileEntries.key, cleanKey)).run();
    } else {
      this.db
        .insert(profileEntries)
        .values({ key: cleanKey, value: cleanValue, updatedAt: now })
        .onConflictDoUpdate({ target: profileEntries.key, set: { value: cleanValue, updatedAt: now } })
        .run();
    }
    return this.record({
      layer: "profile",
      op: before === null ? "add" : cleanValue === null ? "delete" : "update",
      targetId: cleanKey,
      before,
      after: cleanValue,
      reason,
      source,
      runId,
    });
  }

  /**
   * M5 Shared Profile: make the local Profile equal to the User's shared Profile (UserHub). No
   * changelog rows: the change was recorded by the Bot that made it.
   */
  replaceProfile(entries: ReadonlyArray<{ key: string; value: string; updatedAt?: string }>): boolean {
    const current = new Map(this.profile().map((e) => [e.key, e.value]));
    const next = new Map(entries.map((e) => [e.key, e.value]));
    let changed = false;
    for (const key of current.keys()) {
      if (!next.has(key)) {
        this.db.delete(profileEntries).where(eq(profileEntries.key, key)).run();
        changed = true;
      }
    }
    for (const e of entries) {
      if (current.get(e.key) === e.value) continue;
      const at = e.updatedAt ? Date.parse(e.updatedAt) : this.nowMs();
      this.db
        .insert(profileEntries)
        .values({ key: e.key, value: e.value, updatedAt: at })
        .onConflictDoUpdate({ target: profileEntries.key, set: { value: e.value, updatedAt: at } })
        .run();
      changed = true;
    }
    return changed;
  }

  /** M5: mark a Long-term Memory shared with every Bot of the User (or private again). */
  setShared(id: string, shared: boolean): LongTermMemoryEntry {
    const current = this.db.select().from(longTermMemory).where(eq(longTermMemory.id, id)).get();
    if (!current) throw new MemoryNotFoundError();
    if (current.shared !== shared) {
      this.db.update(longTermMemory).set({ shared, updatedAt: this.nowMs() }).where(eq(longTermMemory.id, id)).run();
    }
    return this.getMemory(id)!;
  }

  // --------------------------------------------------------- Profile Proposals

  private toProposal(r: typeof profileProposals.$inferSelect): ProfileProposal {
    return {
      id: r.id,
      botId: this.botId,
      key: r.key,
      proposedValue: r.proposedValue,
      currentValue: r.currentValue,
      reason: r.reason,
      status: r.status,
      createdAt: this.iso(r.createdAt),
      resolvedAt: r.resolvedAt === null ? null : this.iso(r.resolvedAt),
    };
  }

  proposals(status?: ProfileProposal["status"]): ProfileProposal[] {
    const rows = status
      ? this.db.select().from(profileProposals).where(eq(profileProposals.status, status)).all()
      : this.db.select().from(profileProposals).all();
    return rows.map((r) => this.toProposal(r)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  getProposal(id: string): ProfileProposal | null {
    const r = this.db.select().from(profileProposals).where(eq(profileProposals.id, id)).get();
    return r ? this.toProposal(r) : null;
  }

  /**
   * Queue a Profile Proposal (Dreaming never edits Profile alone). Returns null when the value
   * is already set, the same proposal is pending, or the User denied it in the last 30 days.
   */
  createProposal(input: { key: string; value: string | null; reason: string }): ProfileProposal | null {
    const key = this.clean(input.key).slice(0, 80);
    const value = input.value === null ? null : this.clean(input.value).slice(0, 2000);
    if (!key) return null;
    const current = this.db.select().from(profileEntries).where(eq(profileEntries.key, key)).get()?.value ?? null;
    if (current === value) return null;
    const all = this.proposals();
    if (all.some((p) => p.status === "pending" && p.key === key && p.proposedValue === value)) return null;
    if (isProposalBlocked(all, { key, proposedValue: value }, this.clock.now())) return null;
    const row = {
      id: `prop_${crypto.randomUUID()}`,
      key,
      proposedValue: value,
      currentValue: current,
      reason: this.clean(input.reason).slice(0, 500),
      status: "pending" as const,
      createdAt: this.nowMs(),
      resolvedAt: null,
    };
    this.db.insert(profileProposals).values(row).run();
    return this.toProposal(row);
  }

  /** Approve writes Profile with an undoable change; Deny blocks the same proposal for 30 days. */
  resolveProposal(id: string, outcome: "approved" | "denied" | "expired"): ProfileProposal {
    const proposal = this.getProposal(id);
    if (!proposal) throw new MemoryNotFoundError();
    if (proposal.status !== "pending") throw new MemoryConflictError("This proposal is already answered");
    this.db
      .update(profileProposals)
      .set({ status: outcome, resolvedAt: this.nowMs() })
      .where(eq(profileProposals.id, id))
      .run();
    if (outcome === "approved") {
      this.setProfile(proposal.key, proposal.proposedValue, proposal.reason || "Approved Profile Proposal", "dreaming");
    }
    return this.getProposal(id)!;
  }

  // -------------------------------------------------------------- Activity Log

  logActivity(input: {
    kind: ActivityKind;
    heartbeatOutcome?: "silent" | "failed";
    summary: string;
    detail?: string;
    timezone: string;
    /** The entry then shows the state of this Approval. */
    approvalId?: string;
  }): ActivityLogEntry {
    const now = this.nowMs();
    const row = {
      id: input.heartbeatOutcome
        ? `act_heartbeat_${input.heartbeatOutcome}_${crypto.randomUUID()}`
        : `act_${input.approvalId ?? crypto.randomUUID()}`,
      day: localDayKey(now, input.timezone),
      kind: input.kind,
      summary: this.clean(input.summary).slice(0, 2000) || "Activity",
      detail: this.clean(input.detail ?? "").slice(0, 200),
      archived: false,
      createdAt: now,
    };
    this.db.insert(activityLog).values(row).run();
    return this.toActivity(row);
  }

  private toActivity(r: typeof activityLog.$inferSelect): ActivityLogEntry {
    // An entry from before M22 does not know its Approval.
    const approval = r.id.startsWith(APPROVAL_ENTRY) ? this.approval?.(r.id.slice("act_".length)) : null;
    return {
      id: r.id,
      botId: this.botId,
      day: r.day,
      kind: r.kind,
      summary: r.summary,
      detail: r.kind === "approval" ? approvalDetail(approval) : r.detail,
      waiting: approval?.status === "pending",
      createdAt: this.iso(r.createdAt),
    };
  }

  /**
   * One local day (newest first), or search hits across every day (archived days included). The day of an entry
   * comes from its time: the User can have changed the Time zone after the entry.
   */
  activity(query: { day?: string; q?: string }, timezone: string): ActivityDayView {
    const day = query.day ?? localDayKey(this.clock.now(), timezone);
    const text = `%${query.q?.replace(/[%_]/g, "")}%`;
    const found = this.db
      .select()
      .from(activityLog)
      .where(query.q ? or(like(activityLog.summary, text), like(activityLog.detail, text)) : onDay(day, timezone))
      .orderBy(desc(activityLog.createdAt), desc(sql`rowid`));
    const rows = query.q ? found.limit(200).all() : found.all();
    const entries = rows.map((r) => ({ ...this.toActivity(r), day: localDayKey(r.createdAt, timezone) }));
    return { day, entries, days: this.activityDays(timezone) };
  }

  /** Local days that have entries, newest first. */
  private activityDays(timezone: string): string[] {
    const days: string[] = [];
    let start = Infinity;
    const times = this.db.select({ at: activityLog.createdAt }).from(activityLog).orderBy(desc(activityLog.createdAt));
    for (const { at } of times.all()) {
      if (at >= start) continue;
      const day = localDayKey(at, timezone);
      days.push(day);
      if (days.length === 366) break;
      start = startOfDay(day, timezone);
    }
    return days;
  }

  /** Like Approval IDs, the prefix records the outcome without changing the public Activity Log. */
  dreamingActivity(sinceMs: number): ActivityLogEntry[] {
    return this.activitySince(sinceMs).filter(
      (entry) => entry.kind !== "dreaming" && !(entry.kind === "heartbeat" && entry.id.startsWith("act_heartbeat_")),
    );
  }

  activitySince(sinceMs: number): ActivityLogEntry[] {
    return this.db
      .select()
      .from(activityLog)
      .where(gte(activityLog.createdAt, sinceMs))
      .orderBy(asc(activityLog.createdAt))
      .all()
      .map((r) => this.toActivity(r));
  }

  countActivityToday(timezone: string): number {
    const today = localDayKey(this.clock.now(), timezone);
    return this.db.select({ id: activityLog.id }).from(activityLog).where(onDay(today, timezone)).all().length;
  }

  /** Rows older than `beforeDay` that are not archived yet (Dreaming copies them to R2). */
  unarchivedBefore(beforeDay: string): ActivityLogEntry[] {
    return this.db
      .select()
      .from(activityLog)
      .where(eq(activityLog.archived, false))
      .all()
      .filter((r) => r.day < beforeDay)
      .map((r) => this.toActivity(r));
  }

  markArchived(ids: string[]): void {
    if (ids.length > 0) this.db.update(activityLog).set({ archived: true }).where(inArray(activityLog.id, ids)).run();
  }

  // ---------------------------------------------------------- Long-term Memory

  private toMemory(r: typeof longTermMemory.$inferSelect): LongTermMemoryEntry {
    return {
      id: r.id,
      botId: this.botId,
      content: r.content,
      source: r.source,
      shared: r.shared,
      createdAt: this.iso(r.createdAt),
      updatedAt: this.iso(r.updatedAt),
    };
  }

  getMemory(id: string): LongTermMemoryEntry | null {
    const r = this.db.select().from(longTermMemory).where(eq(longTermMemory.id, id)).get();
    return r ? this.toMemory(r) : null;
  }

  /** Every entry (newest first), or the closest matches to `q`. */
  async longTerm(q?: string, limit = 200): Promise<LongTermMemoryEntry[]> {
    if (q) return this.recall(q, Math.min(limit, 50));
    return this.db
      .select()
      .from(longTermMemory)
      .orderBy(desc(longTermMemory.updatedAt))
      .limit(limit)
      .all()
      .map((r) => this.toMemory(r));
  }

  countLongTerm(): number {
    return this.db.select({ id: longTermMemory.id }).from(longTermMemory).all().length;
  }

  /** Vector recall. Falls back to a plain text match when the index has nothing. */
  async recall(query: string, topK = 5): Promise<LongTermMemoryEntry[]> {
    if (!query.trim()) return [];
    let ids: string[] = [];
    try {
      ids = (await this.index.query(query, topK)).map((m) => m.id);
    } catch {
      ids = [];
    }
    const rows =
      ids.length > 0 ? this.db.select().from(longTermMemory).where(inArray(longTermMemory.id, ids)).all() : [];
    const byId = new Map(rows.map((r) => [r.id, r]));
    return ids.flatMap((id) => (byId.has(id) ? [this.toMemory(byId.get(id)!)] : []));
  }

  async addMemory(
    content: string,
    source: Source,
    reason: string,
    runId: string | null = null,
    id = `mem_${crypto.randomUUID()}`,
  ): Promise<{ entry: LongTermMemoryEntry; change: MemoryChangelogEntry } | null> {
    const clean = this.clean(content).slice(0, 4000);
    if (!clean) return null;
    const duplicate = this.db.select().from(longTermMemory).where(eq(longTermMemory.content, clean)).get();
    if (duplicate) return null;
    const now = this.nowMs();
    const row = { id, content: clean, source, shared: false, vectorId: id, createdAt: now, updatedAt: now };
    this.db.insert(longTermMemory).values(row).run();
    await this.index.upsert(id, clean);
    const change = this.record({
      layer: "long-term",
      op: "add",
      targetId: id,
      before: null,
      after: clean,
      reason,
      source,
      runId,
    });
    return { entry: this.toMemory(row), change };
  }

  async updateMemory(
    id: string,
    content: string,
    source: Source,
    reason: string,
    runId: string | null = null,
  ): Promise<MemoryChangelogEntry | null> {
    const current = this.db.select().from(longTermMemory).where(eq(longTermMemory.id, id)).get();
    if (!current) throw new MemoryNotFoundError();
    const clean = this.clean(content).slice(0, 4000);
    if (!clean || clean === current.content) return null;
    this.db
      .update(longTermMemory)
      .set({ content: clean, source, updatedAt: this.nowMs() })
      .where(eq(longTermMemory.id, id))
      .run();
    await this.index.upsert(id, clean);
    return this.record({
      layer: "long-term",
      op: "update",
      targetId: id,
      before: current.content,
      after: clean,
      reason,
      source,
      runId,
    });
  }

  async deleteMemory(
    id: string,
    source: Source,
    reason: string,
    runId: string | null = null,
  ): Promise<MemoryChangelogEntry> {
    const current = this.db.select().from(longTermMemory).where(eq(longTermMemory.id, id)).get();
    if (!current) throw new MemoryNotFoundError();
    this.db.delete(longTermMemory).where(eq(longTermMemory.id, id)).run();
    await this.index.remove([id]);
    return this.record({
      layer: "long-term",
      op: "delete",
      targetId: id,
      before: current.content,
      after: null,
      reason,
      source,
      runId,
    });
  }

  // ---------------------------------------------------------- Memory Changelog

  private record(input: {
    layer: "long-term" | "profile";
    op: "add" | "update" | "delete";
    targetId: string;
    before: string | null;
    after: string | null;
    reason: string;
    source: Source;
    runId: string | null;
  }): MemoryChangelogEntry {
    const row = {
      id: `chg_${crypto.randomUUID()}`,
      ...input,
      reason: this.clean(input.reason).slice(0, 500),
      createdAt: this.nowMs(),
      undoneAt: null,
    };
    this.db.insert(memoryChangelog).values(row).run();
    return this.toChange(row);
  }

  private toChange(r: typeof memoryChangelog.$inferSelect): MemoryChangelogEntry {
    return {
      id: r.id,
      botId: this.botId,
      layer: r.layer,
      op: r.op,
      targetId: r.targetId,
      before: r.before,
      after: r.after,
      reason: r.reason,
      source: r.source,
      createdAt: this.iso(r.createdAt),
      undoneAt: r.undoneAt === null ? null : this.iso(r.undoneAt),
      runId: r.runId,
    };
  }

  changelog(filter: { runId?: string; limit?: number } = {}): MemoryChangelogEntry[] {
    const rows = filter.runId
      ? this.db.select().from(memoryChangelog).where(eq(memoryChangelog.runId, filter.runId)).all()
      : this.db
          .select()
          .from(memoryChangelog)
          .orderBy(desc(memoryChangelog.createdAt), desc(sql`rowid`))
          .limit(Math.min(filter.limit ?? 200, 500))
          .all();
    return rows.map((r) => this.toChange(r)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  /**
   * One-click undo: apply the inverse change and mark the entry undone. Only the newest open
   * change of a target can be undone, so undo never overwrites a later change.
   */
  async undo(changeId: string): Promise<MemoryChangelogEntry> {
    const row = this.db.select().from(memoryChangelog).where(eq(memoryChangelog.id, changeId)).get();
    if (!row) throw new MemoryNotFoundError();
    if (row.undoneAt !== null) throw new MemoryConflictError("This change is already undone");
    // Same-millisecond changes are ordered by insertion (rowid).
    const rowid = sql<number>`rowid`;
    const self = this.db.select({ n: rowid }).from(memoryChangelog).where(eq(memoryChangelog.id, row.id)).get()!.n;
    const newer = this.db
      .select({ id: memoryChangelog.id, createdAt: memoryChangelog.createdAt, n: rowid })
      .from(memoryChangelog)
      .where(
        and(
          eq(memoryChangelog.layer, row.layer),
          eq(memoryChangelog.targetId, row.targetId),
          isNull(memoryChangelog.undoneAt),
        ),
      )
      .all()
      .some((r) => r.id !== row.id && (r.createdAt > row.createdAt || (r.createdAt === row.createdAt && r.n > self)));
    if (newer) throw new MemoryConflictError("Undo the newer change first");
    const now = this.nowMs();
    if (row.layer === "profile") {
      if (row.before === null) this.db.delete(profileEntries).where(eq(profileEntries.key, row.targetId)).run();
      else
        this.db
          .insert(profileEntries)
          .values({ key: row.targetId, value: row.before, updatedAt: now })
          .onConflictDoUpdate({ target: profileEntries.key, set: { value: row.before, updatedAt: now } })
          .run();
    } else if (row.op === "add") {
      this.db.delete(longTermMemory).where(eq(longTermMemory.id, row.targetId)).run();
      await this.index.remove([row.targetId]);
    } else if (row.before !== null) {
      this.db
        .insert(longTermMemory)
        .values({
          id: row.targetId,
          content: row.before,
          source: row.source,
          shared: false,
          vectorId: row.targetId,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoUpdate({ target: longTermMemory.id, set: { content: row.before, updatedAt: now } })
        .run();
      await this.index.upsert(row.targetId, row.before);
    }
    this.db.update(memoryChangelog).set({ undoneAt: now }).where(eq(memoryChangelog.id, changeId)).run();
    return this.toChange(this.db.select().from(memoryChangelog).where(eq(memoryChangelog.id, changeId)).get()!);
  }

  // -------------------------------------------------------------------- Export

  async exportAll(botName: string): Promise<MemoryExport> {
    return {
      bot: botName,
      exportedAt: this.clock.now().toISOString(),
      profile: this.profile(),
      longTermMemory: await this.longTerm(undefined, 10_000),
      activityLog: this.db
        .select()
        .from(activityLog)
        .orderBy(asc(activityLog.createdAt))
        .all()
        .map((r) => this.toActivity(r)),
      changelog: this.changelog({ limit: 500 }),
    };
  }
}
