import {
  delegationRefusal,
  delegationRefusalText,
  isOpenDelegation,
  MAX_DELEGATION_HOPS,
  type BotCharacter,
  type Delegation,
  type DelegationRefusal,
  type MessagePart,
  type TurnState,
} from "@duckbot/domain";
import * as schema from "@duckbot/db/bot-agent";
import { and, desc, eq, gte, isNull, or } from "drizzle-orm";
import type { DrizzleSqliteDODatabase } from "drizzle-orm/durable-sqlite";
import { errorFields, logEvent } from "../observability/log";
import {
  firstLine,
  retryStop,
  type StartSurfaceRunInput,
  type StartSurfaceRunResult,
  type StoredSurface,
  type SurfaceRunEvent,
} from "./surface";

/**
 * Delegation between Bots (M5): `delegate_task` and `message_bot`.
 *
 * The delegating Bot (A) records a Handoff: one `delegations` row (direction `out`) and one trace
 * turn in its thread (run id `dlg_<id>`, origin `delegation`, `actor` = the receiving Bot). The
 * Worked Trace of that turn shows the receiving Bot's avatar and step (Figma I2). The receiving
 * Bot (B) runs a Surface Run under its own Policy and its own daily Run budget. B reports back:
 *
 * - `step`: the trace step changes.
 * - `waiting`: B raised Approvals in its own `ApprovalStore`. A mirrors the Approval cards into
 *   its thread (`bot` = B's slug), so the User answers them in the originating thread or on
 *   Desk. The answer is forwarded to B; B consumes it exactly once.
 * - `ended`: A posts B's reply in the thread and ends the trace.
 *
 * Guards: no self-delegation, no loops (B already in the chain), hop limit
 * (`MAX_DELEGATION_HOPS`), at most `MAX_DELEGATIONS_PER_TURN` per work turn, paused Bots, and
 * B's own daily Run budget.
 */

export interface PeerBot {
  isCopy?: boolean;
  id: string;
  slug: string;
  name: string;
  character: BotCharacter;
  description: string;
  paused: boolean;
}

export interface DelegationPorts {
  selfId: string;
  selfName: () => string;
  resolveBot: (ref: string) => Promise<PeerBot | null>;
  startRemote: (botId: string, input: StartSurfaceRunInput) => Promise<StartSurfaceRunResult>;
  /** Stops the Run and its continuations. `all`: also what continues after the Run ended. False: nothing was active. */
  stopRemote: (botId: string, runId: string, options?: { all: boolean }) => Promise<boolean>;
  rootRunId: (runId: string) => string;
  /** The User stopped this turn. A tool of the turn can still run for a moment. */
  isStopped: (runId: string) => boolean;
  appendMessage: (threadId: string, parts: MessagePart[], runId: string) => string;
  broadcastTurn: (runId: string) => void;
  broadcastThread: (threadId: string, messageId: string) => void;
  broadcastApproval: (approvalId: string, status: string, runId: string) => void;
  now: () => number;
}

type Db = DrizzleSqliteDODatabase<typeof schema>;

/**
 * Archive and Delete look behind a Handoff that ended in this time. Work that was handed on waits at most 24 hours
 * for each Approval. Without a limit, a long conversation would call a Bot for each Handoff that it ever had.
 */
const ENDED_HANDOFF_MS = 7 * 86_400_000;

export const TRACE_PREFIX = "dlg_";

export function isTraceRun(runId: string): boolean {
  return runId.startsWith(TRACE_PREFIX);
}

/** Meta of an inbound delegation Surface Run (stored in `surface_runs.meta`). */
export interface InboundMeta {
  delegationId: string;
  fromBotId: string;
  /** Bots that delegated so far, the first first (includes `fromBotId`). */
  chain: string[];
}

export class Delegations {
  /** Handoffs that `Pause` or `Reassign` stops now. True: the receiving Bot reported the stop. */
  private readonly stopping = new Map<string, boolean>();

  constructor(
    private readonly db: Db,
    private readonly p: DelegationPorts,
  ) {}

  /** The chain of the current work turn: empty unless the turn is itself delegated work. */
  chainOf(runId: string): string[] {
    const root = this.p.rootRunId(runId);
    const row = this.db.select().from(schema.surfaceRuns).where(eq(schema.surfaceRuns.rootRunId, root)).get();
    if (row?.kind !== "delegation") return [];
    const meta = ((row.meta as StoredSurface).meta ?? {}) as Partial<InboundMeta>;
    return Array.isArray(meta.chain) ? meta.chain.filter((x): x is string => typeof x === "string") : [];
  }

  private refuse(refusal: DelegationRefusal, name: string): { status: "refused"; message: string } {
    logEvent("info", "delegation.refused", { botId: this.p.selfId, refusal });
    return { status: "refused", message: delegationRefusalText(refusal, name) };
  }

  /** The receiving Bot, or why it cannot get this work. */
  private async target(ref: string, chain: string[], delegationsThisTurn: number) {
    const bot = await this.p.resolveBot(ref);
    if (!bot) return { refused: this.refuse("unknown-bot", ref.slice(0, 80)) };
    const refusal = delegationRefusal({ fromBotId: this.p.selfId, toBotId: bot.id, chain, delegationsThisTurn });
    if (refusal) return { refused: this.refuse(refusal, bot.name) };
    if (bot.paused) return { refused: this.refuse("paused", bot.name) };
    return { bot };
  }

  /** `delegate_task` / `message_bot` from a work turn of this Bot. */
  async delegate(input: {
    kind: "task" | "message";
    bot: string;
    text: string;
    runId: string;
    threadId: string;
    /** Reassign: keep the chain of the earlier delegation. */
    chain?: string[];
  }): Promise<{ status: "started" | "refused"; message: string; delegationId?: string }> {
    const chain = input.chain ?? this.chainOf(input.runId);
    const sourceRunId = this.p.rootRunId(input.runId);
    const thisTurn = this.db
      .select({ id: schema.delegations.id })
      .from(schema.delegations)
      .where(and(eq(schema.delegations.sourceRunId, sourceRunId), eq(schema.delegations.direction, "out")))
      .all().length;
    const { bot: target, refused } = await this.target(input.bot, chain, input.chain ? 0 : thisTurn);
    if (!target) return refused;
    if (!input.chain && this.p.isStopped(input.runId))
      return { status: "refused", message: "The User stopped this work." };

    const id = `${crypto.randomUUID()}`;
    const traceRunId = `${TRACE_PREFIX}${id}`;
    const remoteRunId = `run_${crypto.randomUUID()}`;
    const nextChain = [...chain, this.p.selfId];
    const fromName = this.p.selfName();
    const now = this.p.now();
    // Rows first: the receiving Bot may report back before `startRemote` returns.
    this.db
      .insert(schema.delegations)
      .values({
        id,
        direction: "out",
        kind: input.kind,
        peerBotId: target.id,
        peerName: target.name,
        task: input.text.slice(0, 4000),
        hop: nextChain.length,
        chain: nextChain,
        status: "working",
        refusal: null,
        threadId: input.threadId,
        traceRunId,
        remoteRunId,
        sourceRunId,
        createdAt: now,
        endedAt: null,
      })
      .run();
    const actor: NonNullable<TurnState["actor"]> = {
      botId: target.id,
      slug: target.slug,
      name: target.name,
      character: target.character,
      delegationId: id,
    };
    this.db
      .insert(schema.turns)
      .values({
        runId: traceRunId,
        threadId: input.threadId,
        origin: "delegation",
        status: "working",
        step: input.kind === "task" ? "Starting the task" : "Reading the question",
        failedSteps: 0,
        assistantMessageId: null,
        parentRunId: null,
        originConnectionId: null,
        startedAt: now,
        endedAt: null,
        actor,
      })
      .run();
    let lost = false;
    const result = await this.p
      .startRemote(target.id, {
        kind: "delegation",
        runId: remoteRunId,
        targetId: id,
        threadId: `delegation:${id}`,
        prompt: input.text,
        systemPrompt: [
          input.kind === "task"
            ? `${fromName} handed you this task for the User. Do it, then reply with the result in a few short lines.`
            : `${fromName} asks you this for the User. Answer in a few short lines.`,
          nextChain.length >= MAX_DELEGATION_HOPS
            ? "You cannot hand this work to another Bot."
            : "Hand it on only if another Bot is clearly better at it.",
        ].join(" "),
        meta: { delegationId: id, fromBotId: this.p.selfId, chain: nextChain } satisfies InboundMeta,
      })
      .catch((): StartSurfaceRunResult => {
        lost = true;
        return { status: "started", runId: remoteRunId };
      });
    // The Bot can have the work although its answer is lost. When the stop also fails, the Handoff stays open.
    if (lost && (await this.stopLost(id, target.id, remoteRunId)))
      return {
        status: "refused",
        message: `${target.name} did not confirm the ${input.kind === "task" ? "task" : "question"}. Tell the User, and do not hand it to another Bot.`,
      };
    if (result.status !== "started") {
      this.db.delete(schema.turns).where(eq(schema.turns.runId, traceRunId)).run();
      this.db.delete(schema.delegations).where(eq(schema.delegations.id, id)).run();
      return this.refuse(result.status === "paused" ? "paused" : "run-limit", target.name);
    }
    // `Pause` before the Run existed could not stop it.
    if (this.row(id)?.status === "paused") await this.p.stopRemote(target.id, remoteRunId).catch(() => false);
    this.p.broadcastTurn(traceRunId);
    logEvent("info", "delegation.started", {
      botId: this.p.selfId,
      toBotId: target.id,
      delegationId: id,
      hop: nextChain.length,
      kind: input.kind,
    });
    return {
      status: "started",
      delegationId: id,
      message: `${target.name} has the ${input.kind === "task" ? "task" : "question"}. The result will show in this thread.`,
    };
  }

  /** Stop work with a lost start answer, and close its Handoff as failed. False: the Bot has or had the work. */
  private async stopLost(id: string, botId: string, runId: string): Promise<boolean> {
    try {
      await this.p.stopRemote(botId, runId);
    } catch {
      return false;
    }
    const d = this.row(id);
    if (d?.status === "done") return false;
    if (d) await this.onEvent(id, { type: "ended", runId, botId, status: "failed", text: "", failedSteps: 0 });
    return true;
  }

  private row(id: string) {
    return this.db
      .select()
      .from(schema.delegations)
      .where(and(eq(schema.delegations.id, id), eq(schema.delegations.direction, "out")))
      .get();
  }

  /** Progress from the receiving Bot. */
  async onEvent(delegationId: string, event: SurfaceRunEvent): Promise<void> {
    const d = this.row(delegationId);
    if (!d || d.remoteRunId === null) return;
    if (!isOpenDelegation(d)) return;
    if (event.type === "ended" && event.status === "stopped" && this.stopping.has(d.id)) {
      this.stopping.set(d.id, true);
      return;
    }
    switch (event.type) {
      case "step": {
        if (event.step) {
          this.db.update(schema.turns).set({ step: event.step }).where(eq(schema.turns.runId, d.traceRunId)).run();
          this.p.broadcastTurn(d.traceRunId);
        }
        return;
      }
      case "waiting": {
        const now = this.p.now();
        const fresh = event.approvalIds.filter(
          (approvalId) =>
            !this.db
              .select()
              .from(schema.delegatedApprovals)
              .where(eq(schema.delegatedApprovals.approvalId, approvalId))
              .get(),
        );
        for (const approvalId of fresh) {
          this.db
            .insert(schema.delegatedApprovals)
            .values({ approvalId, delegationId, peerBotId: d.peerBotId, createdAt: now })
            .run();
        }
        if (fresh.length > 0) {
          const parts: MessagePart[] = [
            ...(event.text ? [{ type: "text" as const, content: event.text }] : []),
            ...fresh.map((approvalId) => ({ type: "approval" as const, approvalId, bot: event.botSlug })),
          ];
          const messageId = this.p.appendMessage(d.threadId, parts, d.traceRunId);
          this.p.broadcastThread(d.threadId, messageId);
          for (const approvalId of fresh) this.p.broadcastApproval(approvalId, "pending", d.traceRunId);
        }
        this.db.update(schema.delegations).set({ status: "waiting" }).where(eq(schema.delegations.id, d.id)).run();
        this.db
          .update(schema.turns)
          .set({ status: "waiting", step: "Needs your Approval" })
          .where(eq(schema.turns.runId, d.traceRunId))
          .run();
        this.p.broadcastTurn(d.traceRunId);
        return;
      }
      case "approval": {
        this.p.broadcastApproval(event.approvalId, event.status, d.traceRunId);
        if (event.status !== "pending") {
          this.db.update(schema.delegations).set({ status: "working" }).where(eq(schema.delegations.id, d.id)).run();
          this.db
            .update(schema.turns)
            .set({ status: "working", step: "Continuing the task" })
            .where(eq(schema.turns.runId, d.traceRunId))
            .run();
          this.p.broadcastTurn(d.traceRunId);
        }
        return;
      }
      case "ended": {
        const now = this.p.now();
        let messageId: string | null = null;
        const text =
          event.status === "done"
            ? event.text.trim()
            : event.status === "stopped"
              ? `${d.peerName} stopped.`
              : `${d.peerName} couldn't finish.`;
        if (text) {
          messageId = this.p.appendMessage(d.threadId, [{ type: "text", content: text }], d.traceRunId);
          this.p.broadcastThread(d.threadId, messageId);
        }
        this.db
          .update(schema.delegations)
          .set({ status: event.status, endedAt: now })
          .where(eq(schema.delegations.id, d.id))
          .run();
        this.db
          .update(schema.turns)
          .set({
            status: event.status,
            step: null,
            failedSteps: event.failedSteps,
            endedAt: now,
            ...(messageId ? { assistantMessageId: messageId } : {}),
          })
          .where(eq(schema.turns.runId, d.traceRunId))
          .run();
        this.p.broadcastTurn(d.traceRunId);
        logEvent("info", "delegation.ended", {
          botId: this.p.selfId,
          delegationId: d.id,
          status: event.status,
          length: firstLine(event.text).length,
        });
        return;
      }
    }
  }

  /**
   * Stop the receiving Bot, then close the Handoff as `paused`. An error leaves the Handoff open, because the
   * Bot can still work. False: no work was stopped, so the Bot finished it or its result is on the way.
   * `closeIfIdle` closes the Handoff also then.
   */
  private async stop(
    d: typeof schema.delegations.$inferSelect,
    { closeIfIdle, all = false }: { closeIfIdle: boolean; all?: boolean },
  ): Promise<boolean> {
    if (this.stopping.has(d.id)) throw new Error("[conflict] This handoff changes now. Try again in a moment.");
    this.stopping.set(d.id, false);
    let stopped = false;
    try {
      if (d.remoteRunId) stopped = await this.p.stopRemote(d.peerBotId, d.remoteRunId, { all });
    } catch (error) {
      if (!this.stopping.get(d.id)) throw error;
    } finally {
      stopped ||= this.stopping.get(d.id) ?? false;
      this.stopping.delete(d.id);
    }
    // The Bot can finish while the request is on its way.
    const current = this.row(d.id);
    if (!current || !isOpenDelegation(current) || !(stopped || closeIfIdle)) return false;
    const now = this.p.now();
    this.db
      .update(schema.delegations)
      .set({ status: "paused", endedAt: now })
      .where(eq(schema.delegations.id, d.id))
      .run();
    this.db
      .update(schema.turns)
      .set({ status: "stopped", step: null, endedAt: now })
      .where(eq(schema.turns.runId, d.traceRunId))
      .run();
    this.p.broadcastTurn(d.traceRunId);
    return true;
  }

  /** Handoff `Pause`: stop the receiving Bot's Run. */
  async pause(delegationId: string): Promise<Delegation> {
    const d = this.row(delegationId);
    if (!d) throw new Error("[not_found] Handoff not found");
    if (isOpenDelegation(d)) await this.stop(d, { closeIfIdle: true });
    return this.get(delegationId)!;
  }

  private handedFrom(sourceRunId: string) {
    return this.db
      .select()
      .from(schema.delegations)
      .where(and(eq(schema.delegations.sourceRunId, sourceRunId), eq(schema.delegations.direction, "out")))
      .all();
  }

  /** Open, or ended a short time ago. */
  private recent() {
    const { endedAt } = schema.delegations;
    return or(isNull(endedAt), gte(endedAt, this.p.now() - ENDED_HANDOFF_MS));
  }

  /** The Runs of this Bot whose Handoffs can still have work. */
  sources(): string[] {
    const rows = this.db
      .selectDistinct({ id: schema.delegations.sourceRunId })
      .from(schema.delegations)
      .where(and(eq(schema.delegations.direction, "out"), this.recent()))
      .all();
    return rows.flatMap((r) => r.id ?? []);
  }

  /** The Run of this Bot that made the Handoff. */
  sourceOf(delegationId: string): string | null {
    return this.row(delegationId)?.sourceRunId ?? null;
  }

  /**
   * As `stopFrom`, but also through Handoffs that ended: the receiving Bot can have handed the work on. A Bot that
   * does not answer does not keep the others, and its Handoff stays open.
   */
  async stopAllFrom(sourceRunId: string): Promise<void> {
    await Promise.all(
      this.handedFrom(sourceRunId).map(async (d) => {
        try {
          await retryStop(async () => {
            if (isOpenDelegation(d) && !this.stopping.has(d.id)) await this.stop(d, { closeIfIdle: true, all: true });
            else if (d.remoteRunId) await this.p.stopRemote(d.peerBotId, d.remoteRunId, { all: true });
          });
        } catch (error) {
          logEvent("warn", "delegation.stop_failed", {
            botId: this.p.selfId,
            delegationId: d.id,
            ...errorFields(error),
          });
        }
      }),
    );
  }

  /** Stop the work that this Run handed to other Bots. The caller stops the Run itself. */
  async stopFrom(sourceRunId: string): Promise<void> {
    for (const d of this.handedFrom(sourceRunId))
      if (isOpenDelegation(d) && !this.stopping.has(d.id)) await this.stop(d, { closeIfIdle: true });
  }

  /**
   * Handoff `Reassign`: hand the same task to another Bot (same chain, same thread). The work must never run two
   * times: it moves only when this call stopped the first Bot. If the other Bot cannot get it, nothing stops.
   */
  async reassign(delegationId: string, bot: string) {
    const d = this.row(delegationId);
    if (!d) throw new Error("[not_found] Handoff not found");
    const ended = "[conflict] This handoff already ended.";
    if (!isOpenDelegation(d)) throw new Error(ended);
    const chain = ((d.chain as string[]) ?? []).slice(0, -1);
    const { bot: target, refused } = await this.target(bot, chain, 0);
    if (!target) return refused;
    if (target.id === d.peerBotId) throw new Error(`[conflict] ${d.peerName} already has this work.`);
    if (!(await this.stop(d, { closeIfIdle: false }))) throw new Error(ended);
    const result = await this.delegate({
      kind: d.kind,
      bot,
      text: d.task,
      runId: d.sourceRunId ?? d.traceRunId,
      threadId: d.threadId,
      chain,
    });
    if (result.status === "refused") return { ...result, message: `${result.message} The work stopped.` };
    return result;
  }

  /** Approval mirrored from a receiving Bot (resolve forwards there). */
  mirroredApproval(approvalId: string): { peerBotId: string; delegationId: string } | null {
    const row = this.db
      .select()
      .from(schema.delegatedApprovals)
      .where(eq(schema.delegatedApprovals.approvalId, approvalId))
      .get();
    return row ? { peerBotId: row.peerBotId, delegationId: row.delegationId } : null;
  }

  /** Pending mirrored Approvals by Bot (for `listApprovals`). */
  mirroredByPeer(): Map<string, string[]> {
    const out = new Map<string, string[]>();
    for (const r of this.db.select().from(schema.delegatedApprovals).all()) {
      out.set(r.peerBotId, [...(out.get(r.peerBotId) ?? []), r.approvalId]);
    }
    return out;
  }

  get(id: string): Delegation | null {
    const d = this.row(id);
    return d ? this.toDelegation(d) : null;
  }

  list(limit = 50): Delegation[] {
    return this.db
      .select()
      .from(schema.delegations)
      .where(eq(schema.delegations.direction, "out"))
      .orderBy(desc(schema.delegations.createdAt))
      .limit(Math.min(Math.max(limit, 1), 200))
      .all()
      .map((d) => this.toDelegation(d));
  }

  private toDelegation(d: typeof schema.delegations.$inferSelect): Delegation {
    return {
      id: d.id,
      kind: d.kind,
      fromBotId: this.p.selfId,
      toBotId: d.peerBotId,
      toName: d.peerName,
      task: d.task,
      hop: d.hop,
      chain: (d.chain as string[]) ?? [],
      status: d.status,
      refusal: (d.refusal as DelegationRefusal | null) ?? null,
      threadId: d.threadId,
      traceRunId: d.traceRunId,
      remoteRunId: d.remoteRunId,
      createdAt: new Date(d.createdAt).toISOString(),
      endedAt: d.endedAt === null ? null : new Date(d.endedAt).toISOString(),
    };
  }
}
