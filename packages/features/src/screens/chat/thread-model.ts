import {
  accountQuestion,
  appAccountText,
  APP_APPROVAL_TOOL,
  APP_TOOL,
  approvalAccount,
  PUBLISH_REPORT_TOOL,
  CODING_AGENT_LABELS,
  codingApproval,
  describeSchedule,
  emailOf,
  isRoutineChange,
  isTriggerChange,
  MCP_RUN_TOOL,
  mustReadApproval,
  publishedReport,
  routineCard,
  isNothingToReport,
  looksLikeEmoji,
  userMessageId,
  type Approval,
  type SavedCall,
  type BotCharacter,
  type PublishedReport,
  type ChatFileState,
  type ChatMessage,
  type CodingPlace,
  type CodingAgent,
  type CodingRun,
  type IncomingEmail,
  type PictureView,
  type Quote,
  type Reaction,
  type TurnState,
  type WorkStep as DomainStep,
  type ModelSlot,
  type ModelVendor,
} from "@duckbot/domain";
import {
  mapAssistantMessage,
  splitGenUi,
  type ApprovalDetail,
  type ChatMessageData,
  type SourceMessage,
  type WorkStep,
  type WorkedTraceData,
  type WorkedTraceState,
} from "@duckbot/ui";

/**
 * Pure thread model (chat.md). Builds the rendered thread from server truth:
 * persisted messages + turns (HTTP, refreshed by live events), a live overlay of assistant
 * messages still streaming (`useChat`), and optimistic User messages not yet persisted.
 *
 * - One Bot item per turn lineage: a continuation turn (`parentRunId`) merges into its parent
 *   when nothing the User said sits between them (Approval continuation). A steer follow-up turn
 *   comes after the steer message, so it starts its own item.
 * - One Worked Trace per item, placed before the text of the last turn (Figma C3).
 * - Approval cards come only from server Approval rows (never from tool parts).
 */

export type ApprovalView = Pick<
  Approval,
  "id" | "runId" | "toolName" | "actionClass" | "summary" | "input" | "status" | "expiresAt" | "createdAt"
> & {
  /** `loading`: the live event said `denied`, and the saved reason is not here yet. */
  closedBy?: Approval["closedBy"] | "loading";
};

export interface PendingUserMessage {
  /** Run id the client chose for the frame. */
  runId: string;
  text: string;
  quote?: Quote | undefined;
  createdAt: number;
}

export interface OverlayMessage extends SourceMessage {
  runId: string | null;
}

export interface ThreadInput {
  messages: readonly ChatMessage[];
  turns: readonly (
    | TurnState
    | (Omit<TurnState, "steps" | "assistantMessageId"> & { steps: DomainStep[]; assistantMessageId?: string | null })
  )[];
  approvals: readonly ApprovalView[];
  /** Server-confirmed live Approval states (LiveStore). */
  approvalStatus: Readonly<Record<string, Approval["status"]>>;
  overlay: readonly OverlayMessage[];
  /** Message ids that were ever persisted (a retry deletes them; never resurrect from the overlay). */
  everPersisted: ReadonlySet<string>;
  /** Message ids and run ids that Retry or Edit deleted on the server (live event). */
  removedIds?: readonly string[];
  pending: readonly PendingUserMessage[];
  /** Steer messages the Bot read (live `steer-read`), before the refetch lands. */
  readIds: ReadonlySet<string>;
  /** Secret requests announced on the socket: requestId → runId. */
  liveSecrets: Readonly<Record<string, string | null>>;
  mode: "simple" | "advanced";
  /** Run ids the User asked to stop (label `Stopping…` until the server confirms). */
  stopping: ReadonlySet<string>;
  /** Error codes from RUN_ERROR chunks by run id (this session only). */
  runErrors: Readonly<Record<string, string>>;
  /** Reactions by message id, for a reply that still streams (LiveStore). */
  liveReactions?: Readonly<Record<string, readonly Reaction[]>> | undefined;
  /** Coding Agent Runs delegated from this thread (M3): shown under the turn that started them. */
  codingRuns?: readonly CodingRun[];
  now: number;
}

export interface UserItem {
  call?: SavedCall;
  kind: "user";
  id: string;
  text: string;
  quote?: Quote | undefined;
  /** Files that the Bot could not read in full, by file id (server truth). */
  fileStates?: Readonly<Record<string, ChatFileState>>;
  waiting: boolean;
  /** Not persisted yet. */
  pending: boolean;
  reactions?: readonly Reaction[] | undefined;
  createdAt: number;
}

export type BotSegment =
  /** `react`: this is the last bubble of a message, so the reactions of the message are here. */
  | {
      kind: "text";
      message: ChatMessageData;
      /** The saved message, or the one that the server saves at the end of the stream. */
      messageId: string;
      react?: { messageId: string; reactions?: readonly Reaction[] | undefined };
    }
  | { kind: "approval"; approval: ApprovalView & { status: Approval["status"] } }
  | { kind: "secret"; requestId: string }
  | ({ kind: "report" } & PublishedReport)
  | { kind: "pictures"; pictures: readonly PictureView[] };

export type TurnProblem =
  /** `vendor`: the provider that refused the key. Null for a Coding Agent, which has its own key. */
  | { kind: "model-key"; vendor: string | null }
  /** The computer of the Coding Agent. `backup`: a BYOK Model finished the Turn. */
  | { kind: "agent-computer"; agent: CodingAgent | null; reason: "removed" | "changed" | "off"; backup: boolean }
  /** The sign-in of an App expired. The Bot can have finished the rest of the work. */
  | { kind: "app"; app: string; name: string }
  /** A custom MCP server gave no result. `server`: its id. */
  | {
      kind: "mcp";
      server: string;
      name: string;
      reason: "sign-in" | "not-connected" | "limit";
      resetsAt: string | null;
    }
  /** The vendor does not have the Model any more. `backup`: the Backup Model finished the Turn. */
  | {
      kind: "model-stopped";
      vendor: ModelVendor;
      model: string;
      slot: ModelSlot;
      day: string | null;
      backup: boolean;
    }
  | { kind: "model"; description: string }
  | { kind: "failed" }
  | { kind: "failover"; label: string };

/** An open Handoff as its progress row shows it. */
export interface OpenHandoff {
  id: string;
  toBotId: string;
  toName: string;
  character: BotCharacter;
  step: string | null;
  startedAt: string;
}

export interface BotItem {
  kind: "bot";
  /** Root run id of the lineage (or the message id for a message without a run). */
  id: string;
  runIds: string[];
  /** Segments of earlier turns (before the trace). */
  before: BotSegment[];
  /** Runs of this Turn, including terminal commands and Skill scripts. */
  outputRuns?: CodingRun[];
  agentTrace?: { run: CodingRun; steps: WorkStep[] };
  trace: (WorkedTraceData & { label?: string }) | null;
  /** The steps show only after `Show steps` (`stepsOnRequest`). */
  stepsOnRequest?: boolean;
  /** The last bubble of this item has `Show steps` for the steps of the item with this id. */
  stepsOf?: string;
  /** Another Bot does this work now: its progress row replaces the trace. */
  handoff?: OpenHandoff;
  /** Segments of the last turn (after the trace). */
  after: BotSegment[];
  status: TurnState["status"] | null;
  /** Reply text of a turn that continues below a steer message: no trace, no problem card. */
  continuation?: boolean;
  problem: TurnProblem | null;
  createdAt: number;
}

/** An incoming email. The User did not write it, so it has no Edit, and no Retry of its answer. */
export interface EmailItem {
  kind: "email";
  id: string;
  email: IncomingEmail;
  createdAt: number;
}

export type ThreadItem = UserItem | BotItem | EmailItem;

/** The answer at the end of the thread is for an email. An email Run can have sent something, so it never repeats. */
export function answersEmail(items: readonly ThreadItem[]): boolean {
  return [...items].reverse().find((i) => i.kind !== "bot")?.kind === "email";
}

const ACTIVE = new Set(["working", "waiting"]);

function time(value: string | null | undefined): number {
  return value ? Date.parse(value) : 0;
}

export function isNothingToReportMessage(input: string | ReadonlyArray<{ type: string; content?: unknown }>): boolean {
  const text =
    typeof input === "string"
      ? input.trim()
      : input
          .map((p) => (p.type === "text" && typeof p.content === "string" ? p.content : ""))
          .join("")
          .trim();
  return text.length > 0 && isNothingToReport(text);
}

type AnyTurn = ThreadInput["turns"][number];

/** The one rule of each Surface: after a good result, Simple Mode shows the steps only on request. */
export function stepsOnRequest(state: WorkedTraceState, mode: ThreadInput["mode"]): boolean {
  return state === "done" && mode === "simple";
}

/** The Markdown of a Bot message, without the source of its Generative UI card. */
export function messageText(text: string): string {
  const { source, before, after } = splitGenUi(text);
  return source === null ? text : [before, after].filter(Boolean).join("\n\n");
}

/** The last bubble of an item. A message that is only a card has no bubble. */
export function lastBubble(item: BotItem): BotSegment | undefined {
  return [...item.before, ...item.after].filter(isBubble).at(-1);
}

const isBubble = (s: BotSegment) => s.kind === "text" && messageText(s.message.text) !== "";

/** Gives `Show steps` to the last bubble of each reply with hidden steps. */
function placeShowSteps(items: readonly ThreadItem[]): void {
  const bots = items.filter((i) => i.kind === "bot");
  for (const item of bots) {
    if (!item.stepsOnRequest) continue;
    // After a steer message, the reply continues in a later item.
    const reply = [item, ...bots.filter((b) => b.continuation && item.runIds.includes(b.runIds[0]!))];
    const last = reply.filter(lastBubble).at(-1);
    if (last) last.stepsOf = item.id;
  }
}

export function buildThread(source: ThreadInput): ThreadItem[] {
  // The reads of messages and Turns can still have what Retry or Edit deleted.
  const removed = new Set(source.removedIds);
  const input: ThreadInput = {
    ...source,
    messages: source.messages.filter((m) => !removed.has(m.id)),
    turns: source.turns.filter((t) => !removed.has(t.runId)),
  };
  const hiddenHeartbeatRuns = new Set<string>(input.turns.filter((t) => t.origin === "heartbeat").map((t) => t.runId));
  const visibleTurns = input.turns.filter((t) => !hiddenHeartbeatRuns.has(t.runId));
  const turns = new Map<string, AnyTurn>(visibleTurns.map((t) => [t.runId, t]));
  const items: ThreadItem[] = [];
  const lineageOf = new Map<string, BotItem>();
  const persistedIds = new Set(input.messages.map((m) => m.id));

  const lastItem = () => items[items.length - 1];

  /** The answer to an email stays below its card, also when the User wrote in the chat meanwhile. */
  const isEmailRun = (runId: string) => turns.get(runId)?.origin === "email";

  /** The Bot item for a run: merge into the parent lineage when it is the newest item. */
  const itemFor = (runId: string, createdAt: number): BotItem => {
    const existing = lineageOf.get(runId);
    if (existing) return existing;
    const turn = turns.get(runId);
    const parent = turn?.parentRunId ? lineageOf.get(turn.parentRunId) : undefined;
    const last = lastItem();
    if (parent && (last === parent || isEmailRun(runId))) {
      parent.runIds.push(runId);
      lineageOf.set(runId, parent);
      return parent;
    }
    const item: BotItem = {
      kind: "bot",
      id: runId,
      runIds: [runId],
      before: [],
      trace: null,
      after: [],
      status: null,
      problem: null,
      createdAt,
    };
    items.push(item);
    lineageOf.set(runId, item);
    return item;
  };

  /** Where reply text of a run goes: below any User message sent after its item (steer). */
  const replyItemFor = (runId: string, createdAt: number, key: string): BotItem => {
    const item = itemFor(runId, createdAt);
    if (isEmailRun(runId)) return item;
    const at = items.indexOf(item);
    if (!items.slice(at + 1).some((i) => i.kind === "user")) return item;
    const last = lastItem();
    if (last?.kind === "bot" && last.continuation && last.runIds.includes(runId)) return last;
    const cont: BotItem = {
      kind: "bot",
      id: `${runId}:${key}`,
      runIds: [runId],
      before: [],
      trace: null,
      after: [],
      status: null,
      problem: null,
      createdAt,
      continuation: true,
    };
    items.push(cont);
    return cont;
  };

  const assistantSegments = new Map<string, Map<string, BotSegment[]>>();
  const pushSegments = (item: BotItem, runId: string, segments: BotSegment[]) => {
    let byRun = assistantSegments.get(item.id);
    if (!byRun) assistantSegments.set(item.id, (byRun = new Map()));
    byRun.set(runId, [...(byRun.get(runId) ?? []), ...segments]);
  };
  const thinkingByTool = new Map<string, string>();
  const textOf = (msg: SourceMessage, streaming: boolean, messageId = msg.id): BotSegment[] => {
    const turn = mapAssistantMessage(msg, { running: streaming });
    for (const step of turn.trace?.steps ?? []) {
      if (step.thinkingBefore) thinkingByTool.set(step.id, step.thinkingBefore);
    }
    return turn.messages.map((m) => ({ kind: "text" as const, message: m, messageId }));
  };

  // After an Approval, the result of `publish_report` is in a later message than its call.
  const reportCalls = new Set(
    input.messages.flatMap((m) =>
      m.parts.flatMap((p) => (p.type === "tool-call" && p.name === PUBLISH_REPORT_TOOL ? [p.id] : [])),
    ),
  );
  /** Returns the bubble that got the reactions, so a later part of a streaming reply can take them over. */
  const addReactions = (segments: BotSegment[], messageId: string, reactions: readonly Reaction[] | undefined) => {
    const bubble = segments.filter(isBubble).at(-1);
    if (bubble?.kind !== "text") return undefined;
    bubble.react = { messageId, reactions };
    return bubble;
  };

  const calls = new Map<string, UserItem>();
  for (const m of input.messages) {
    if (m.runId && hiddenHeartbeatRuns.has(m.runId)) continue;
    const created = time(m.createdAt);
    const email = m.role === "user" ? emailOf(m.parts) : null;
    if (email) {
      items.push({ kind: "email", id: m.id, email, createdAt: created });
      if (m.runId && turns.has(m.runId)) itemFor(m.runId, created);
      continue;
    }
    if (m.role === "user") {
      const part = m.parts[0];
      if (part?.type === "text" && part.call) {
        const { call, content } = part;
        const first = calls.get(call.id);
        if (first) first.text += "\n\n" + content.replace(/^Live Call\n\n/, "");
        else {
          const item: UserItem = {
            kind: "user",
            id: m.id,
            text: content,
            createdAt: created,
            pending: false,
            waiting: false,
            call,
          };
          calls.set(call.id, item);
          items.push(item);
        }
        continue;
      }
      items.push({
        kind: "user",
        id: m.id,
        text: m.parts.map((p) => (p.type === "text" ? p.content : "")).join(""),
        quote: m.parts.map((p) => (p.type === "text" ? p.quote : undefined)).find(Boolean),
        fileStates: Object.assign({}, ...m.parts.map((p) => (p.type === "text" ? p.fileStates : undefined))),
        waiting: m.delivery === "waiting" && !input.readIds.has(m.id),
        pending: false,
        reactions: m.reactions,
        createdAt: created,
      });
      // A User message starts its turn: place the Bot item right after it.
      if (m.runId && m.delivery !== "waiting" && turns.has(m.runId)) itemFor(m.runId, created);
      continue;
    }
    if (m.role !== "assistant") continue;
    const reports = m.parts.flatMap((p) =>
      p.type === "tool-result" && reportCalls.has(p.toolCallId) ? (publishedReport(p.content) ?? []) : [],
    );
    // A Bot that has nothing to say can still have published a Report: its link needs the card.
    const silent = isNothingToReportMessage(m.parts);
    const runId = m.runId ?? m.id;
    if (silent && reports.length === 0 && !turns.get(runId)?.pictures?.length) continue;
    const item = replyItemFor(runId, created, m.id);
    const segments = silent ? [] : textOf(m as unknown as SourceMessage, false);
    addReactions(segments, m.id, m.reactions);
    for (const p of m.parts) {
      if (p.type === "secret-request") segments.push({ kind: "secret", requestId: p.requestId });
    }
    segments.push(...reports.map((report) => ({ kind: "report" as const, ...report })));
    pushSegments(item, runId, segments);
  }

  // Optimistic User messages, each followed by its turn.
  const unsaved = input.pending.filter((p) => !persistedIds.has(userMessageId(p.runId)));
  let placed = 0;
  const placePending = (count: number) => {
    for (; placed < count; placed++) {
      const p = unsaved[placed]!;
      items.push({
        kind: "user",
        id: `pending:${p.runId}`,
        text: p.text,
        quote: p.quote,
        waiting: false,
        pending: true,
        createdAt: p.createdAt,
      });
      if (turns.has(p.runId)) itemFor(p.runId, p.createdAt);
    }
  };
  /** This run, then the runs that it continues. */
  const withParents = (runId: string): string[] => {
    const ids: string[] = [];
    for (let id: string | null | undefined = runId; id && ids.length < 16; id = turns.get(id)?.parentRunId)
      ids.push(id);
    return ids;
  };
  /** The reply can come before the list has the User message that it answers: that message goes first. */
  const placeQuestionOf = (runId: string) => {
    for (const id of withParents(runId)) placePending(unsaved.findIndex((p) => p.runId === id) + 1);
  };
  // The Bot read these steer messages, so its next text answers them.
  placePending(unsaved.map((p) => input.readIds.has(userMessageId(p.runId))).lastIndexOf(true) + 1);

  // Live overlay: assistant messages still streaming, or done while the saved message still loads.
  const reactable = new Map<string, BotSegment>();
  // A reply can stream as more messages. The server saves them as one, with the id of the first.
  const replyIds = new Map<string, string>();
  for (const o of input.overlay)
    if (o.role === "assistant" && o.runId && !replyIds.has(o.runId)) replyIds.set(o.runId, o.id);
  const savedReplies = new Set(input.messages.map((m) => (m.role === "assistant" ? m.runId : null)));
  /** The list has a newer message than the end of this Turn, so it has no saved reply: it was removed. */
  const isGone = (turn: AnyTurn) =>
    !!turn.endedAt && input.messages.some((m) => time(m.createdAt) > time(turn.endedAt));
  for (const o of input.overlay) {
    if (o.role !== "assistant" || persistedIds.has(o.id) || input.everPersisted.has(o.id) || !o.runId) continue;
    if (removed.has(o.id) || removed.has(o.runId)) continue;
    // A reply of one emoji becomes a reaction, so it is no bubble: not while it streams, and not after the Turn.
    if (hiddenHeartbeatRuns.has(o.runId) || isNothingToReportMessage(o.parts) || isReactionReply(o.parts)) continue;
    const turn = turns.get(o.runId);
    const ended = turn !== undefined && !ACTIVE.has(turn.status);
    // Also after Stop or a failure, the part of the reply that the User read stays until its saved message loads.
    if (ended && (savedReplies.has(o.runId) || isGone(turn))) continue;
    placeQuestionOf(o.runId);
    const item = replyItemFor(o.runId, input.now, o.id);
    const replyId = replyIds.get(o.runId) ?? o.id;
    const segments = textOf(o, !ended, replyId);
    const bubble = addReactions(segments, replyId, input.liveReactions?.[replyId]);
    const before = reactable.get(o.runId);
    if (bubble && before?.kind === "text") delete before.react;
    if (bubble) reactable.set(o.runId, bubble);
    pushSegments(item, o.runId, segments);
  }

  // Active turns nobody placed yet (background Runs, continuations after a later message), and
  // ended continuations with no message of their own (an Approval continuation that was stopped)
  // while their parent is still the newest item: their status ends the lineage.
  for (const t of visibleTurns) {
    if (lineageOf.has(t.runId) || input.pending.some((p) => p.runId === t.runId)) continue;
    placeQuestionOf(t.runId);
    const parent = t.parentRunId ? lineageOf.get(t.parentRunId) : undefined;
    if (ACTIVE.has(t.status) || (parent && (parent === lastItem() || isEmailRun(t.runId))))
      itemFor(t.runId, time(t.startedAt));
  }

  placePending(unsaved.length);

  // Approvals and live Secret requests attach to their run's lineage.
  const placedSecrets = new Set<string>();
  for (const segs of assistantSegments.values())
    for (const list of segs.values()) for (const s of list) if (s.kind === "secret") placedSecrets.add(s.requestId);
  // Approvals of the turn first, then each Coding Agent Run it started, with that Run's own
  // permission Approvals (they carry the Coding Run id) right under its card.
  // A continuation turn with no message of its own is not placed: use its nearest placed parent.
  const placedTurn = (runId: string) => withParents(runId).find((id) => lineageOf.has(id));
  const codingRunIds = new Set((input.codingRuns ?? []).map((r) => r.id));
  const sortedApprovals = [...input.approvals].sort((x, y) => time(x.createdAt) - time(y.createdAt));
  const placeApproval = (a: ApprovalView, runId: string) => {
    const item = lineageOf.get(runId);
    if (!item) return;
    // A saved answer is final. The live status can be older, for example after a lost connection.
    const status = a.status === "pending" ? (input.approvalStatus[a.id] ?? a.status) : a.status;
    const reasonLoads = status === "denied" && a.status === "pending";
    pushSegments(item, runId, [
      { kind: "approval", approval: { ...a, status, ...(reasonLoads ? { closedBy: "loading" as const } : {}) } },
    ]);
  };
  for (const a of sortedApprovals) {
    if (a.runId && !codingRunIds.has(a.runId)) placeApproval(a, a.runId);
  }
  const agentsByItem = new Map<BotItem, CodingRun[]>();
  /** Computer of a terminal command or a Skill script, by tool call. */
  const computerByCall = new Map<string, string>();
  for (const r of input.codingRuns ?? []) {
    const turnRunId = r.turnRunId ? placedTurn(r.turnRunId) : undefined;
    if (!turnRunId) continue;
    const item = lineageOf.get(turnRunId)!;
    (item.outputRuns ??= []).push(r);
    if (r.agent) {
      const group = agentsByItem.get(item) ?? [];
      group.push(r);
      agentsByItem.set(item, group);
    } else if (r.toolCallId && r.computerName) computerByCall.set(r.toolCallId, r.computerName);
    for (const a of sortedApprovals) if (a.runId === r.id) placeApproval(a, turnRunId);
  }
  for (const [requestId, runId] of Object.entries(input.liveSecrets)) {
    if (placedSecrets.has(requestId)) continue;
    const item = runId ? lineageOf.get(runId) : undefined;
    if (item && runId) pushSegments(item, runId, [{ kind: "secret", requestId }]);
  }

  // The pictures of a Run are above its text, so the text that streams does not move them.
  for (const { runId, pictures } of visibleTurns) {
    const placed = pictures?.length ? placedTurn(runId) : undefined;
    const item = placed && lineageOf.get(placed);
    if (!pictures || !item) continue;
    let byRun = assistantSegments.get(item.id);
    if (!byRun) assistantSegments.set(item.id, (byRun = new Map()));
    byRun.set(placed, [{ kind: "pictures", pictures }, ...(byRun.get(placed) ?? [])]);
  }

  // Finish each Bot item: order segments, build the one Worked Trace.
  for (const item of items) {
    if (item.kind !== "bot") continue;
    if (item.continuation) {
      const segs = assistantSegments.get(item.id);
      for (const list of segs?.values() ?? []) item.after.push(...list);
      continue;
    }
    const byRun = assistantSegments.get(item.id) ?? new Map<string, BotSegment[]>();
    const runs = item.runIds;
    const lastRun = runs[runs.length - 1]!;
    for (const r of runs.slice(0, -1)) item.before.push(...(byRun.get(r) ?? []));
    item.after.push(...(byRun.get(lastRun) ?? []));
    const lineage = runs.map((r) => turns.get(r)).filter((t): t is AnyTurn => Boolean(t));
    if (lineage.length === 0) continue;
    const last = lineage[lineage.length - 1]!;
    item.status = last.status;
    if (last.actor && ACTIVE.has(last.status)) {
      const { delegationId, botId, name, character } = last.actor;
      const { step, startedAt } = last;
      item.handoff = { id: delegationId, toBotId: botId, toName: name, character, step, startedAt };
      continue;
    }
    const steps = lineageSteps(lineage, last.status);
    const failover = steps.find((s) => s.kind === "failover");
    // For a stopped Model, the card waits for `problem`, which has its name.
    if (failover && failover.errorCode !== "model_stopped") item.problem = { kind: "failover", label: failover.label };
    const agents = agentsByItem.get(item);
    // The next Run of the same work can find the server well again. Only an ended sign-in stays.
    const connection = [...lineage]
      .reverse()
      .find(
        ({ problem }) =>
          problem?.code === "app_sign_in" ||
          (problem?.code === "mcp" && (problem.reason === "sign-in" || problem === last.problem)),
      )?.problem;
    const ended = last.status === "done" || last.status === "failed";
    const stopped = [...lineage].reverse().find(({ problem }) => problem?.code === "model_stopped")?.problem;
    if (ended && connection?.code === "app_sign_in") {
      item.problem = { kind: "app", app: connection.app, name: connection.name };
    } else if (ended && connection?.code === "mcp") {
      const { server, name, reason, resetsAt } = connection;
      item.problem = { kind: "mcp", server, name, reason, resetsAt };
    } else if (stopped?.code === "model_stopped" && (last.status === "done" || last.problem === stopped)) {
      const { vendor, model, slot, day } = stopped;
      item.problem = { kind: "model-stopped", vendor, model, slot, day, backup: last.status === "done" };
    } else if (ended && last.problem?.code === "agent_computer") {
      const { agent, reason } = last.problem;
      item.problem = { kind: "agent-computer", agent, reason, backup: last.status === "done" };
    } else if (last.status === "failed" && !agents?.some((r) => r.status === "failed" || r.status === "timed_out")) {
      // The card of a failed Coding Agent Run already shows its error.
      const code = input.runErrors[last.runId];
      item.problem =
        last.problem?.code === "model_key" || code === "model_key_missing"
          ? { kind: "model-key", vendor: last.problem?.code === "model_key" ? last.problem.vendor : null }
          : last.problem?.code === "model_server" || code === "model_server"
            ? { kind: "model", description: "The server could not reach the model. Your key is not the problem." }
            : code === "model_request" || code === "model_access"
              ? {
                  kind: "model",
                  description:
                    code === "model_access"
                      ? "Check the model ID and your provider access in Settings."
                      : "The provider rejected this request. Check the model and its tool support.",
                }
              : { kind: "failed" };
    }
    const uiSteps: WorkStep[] = steps
      .filter((s) => !agents || s.toolName !== "coding_agent")
      .filter((s) => s.kind !== "failover" && s.kind !== "notice")
      .map((s) => ({
        id: s.id,
        label: computerByCall.has(s.toolCallId ?? "") ? `${s.label} on ${computerByCall.get(s.toolCallId!)}` : s.label,
        status: s.status,
        ...(input.mode === "advanced"
          ? {
              ...(s.input ? { input: s.input } : {}),
              ...(s.output ? { output: s.output } : {}),
              ...(s.toolCallId && thinkingByTool.get(s.toolCallId)
                ? { thinkingBefore: thinkingByTool.get(s.toolCallId) }
                : {}),
            }
          : {}),
      }));
    const anyWorking = lineage.some((t) => t.status === "working");
    const waiting = last.status === "waiting";
    const start = Math.min(...lineage.map((t) => time(t.startedAt)));
    const end = anyWorking ? input.now : Math.max(...lineage.map((t) => time(t.endedAt) || time(t.startedAt)));
    const state: WorkedTraceState = anyWorking
      ? "working"
      : last.status === "stopped"
        ? "stopped"
        : steps.some((s) => s.status === "error") || lineage.some((t) => t.failedSteps > 0)
          ? "failed"
          : "done";
    // A Turn can fail after its last step: then it has no failed step, and its row stays.
    const onRequest = last.status === "done" && stepsOnRequest(state, input.mode);
    // Hidden while the lineage waits on an Approval (C1), and when there was no work at all.
    // A resumed Approval and its original turn share a single disclosure.
    if (agents) {
      agents.sort((a, b) => time(a.startedAt) - time(b.startedAt));
      const run = agents.pop()!;
      for (const previous of agents)
        uiSteps.push({
          id: previous.id,
          label: previous.computerName ? `${previous.title} · ${previous.computerName}` : previous.title,
          status:
            previous.status === "succeeded"
              ? "done"
              : previous.status === "cancelled"
                ? "stopped"
                : previous.status === "failed" || previous.status === "timed_out"
                  ? "error"
                  : "running",
        });
      item.agentTrace = { run, steps: uiSteps };
      item.stepsOnRequest =
        onRequest && run.status === "succeeded" && uiSteps.every((s) => s.status !== "error" && s.status !== "running");
      continue;
    }
    if (waiting || (uiSteps.length === 0 && !anyWorking && state !== "stopped")) continue;
    const stopping = runs.some((r) => input.stopping.has(r)) && anyWorking;
    item.trace = {
      state,
      steps: uiSteps,
      elapsedMs: Math.max(0, end - start),
      ...(stopping ? { label: "Stopping…" } : {}),
    };
    item.stepsOnRequest = onRequest;
  }
  placeShowSteps(items);
  // The Bot answered only with a reaction: there is nothing to show below the User message.
  return items.filter(
    (i) =>
      i.kind !== "bot" ||
      i.status !== "done" ||
      i.trace !== null ||
      i.problem !== null ||
      Boolean(i.outputRuns?.length) ||
      i.before.length + i.after.length > 0,
  );
}

/** A reply that is only an emoji so far. The server decides at its end if it is a reaction of the Bot. */
function isReactionReply(parts: OverlayMessage["parts"]): boolean {
  if (parts.some((p) => p.type !== "text" && p.type !== "thinking")) return false;
  return looksLikeEmoji(parts.map((p) => (p.type === "text" ? (p as { content: string }).content : "")).join(""));
}

/**
 * Steps of a lineage, oldest first. An Approval continuation records its tool step again under
 * the same `toolCallId`: the newer step replaces the older one in place, so the trace never shows
 * one call twice or a stale `pending` copy. When the lineage was stopped, a step still pending or
 * running did not finish: it shows as stopped.
 */
function lineageSteps(lineage: readonly AnyTurn[], lastStatus: AnyTurn["status"]): DomainStep[] {
  const out: DomainStep[] = [];
  const byCall = new Map<string, number>();
  for (const t of lineage) {
    for (const step of t.steps) {
      const at = step.toolCallId ? byCall.get(step.toolCallId) : undefined;
      if (at !== undefined) {
        out[at] = step;
        continue;
      }
      if (step.toolCallId) byCall.set(step.toolCallId, out.length);
      out.push(step);
    }
  }
  if (lastStatus !== "stopped") return out;
  return out.map((s) => (s.status === "pending" || s.status === "running" ? { ...s, status: "stopped" } : s));
}

/** The item that shows a message, or `undefined` when `Retry` or `Edit` deleted it. */
export function itemOfMessage(items: readonly ThreadItem[], messageId: string): ThreadItem | undefined {
  return items.find((i) =>
    i.kind === "bot"
      ? [...i.before, ...i.after].some((s) => isBubble(s) && s.kind === "text" && s.messageId === messageId)
      : i.id === messageId,
  );
}

/** The persisted User message that `↑` / Edit may change: the last one, when the Bot is idle. */
export function lastUserMessage(items: readonly ThreadItem[]): UserItem | null {
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i]!;
    if (item.kind === "email") return null;
    if (item.kind === "user") return item.pending || item.call ? null : item;
  }
  return null;
}

/** Index of the first item that arrived after `lastSeen` and is not the User's own. */
export function firstNewIndex(items: readonly ThreadItem[], lastSeen: number | null): number {
  if (lastSeen === null) return -1;
  const i = items.findIndex((it) => it.kind !== "user" && it.createdAt > lastSeen);
  return i;
}

/** `From Work · alex@example.com` (Figma G87): the one account that the call uses, from the server. */
function accountLine(a: Pick<ApprovalView, "actionClass" | "input">): string | null {
  const account = approvalAccount(a.input);
  const text = account && appAccountText(account);
  if (!text) return null;
  const from = a.actionClass === "send" || a.actionClass === "read" || a.actionClass === "spend";
  return `${from ? "From" : "In"} ${visibleText(text)}`;
}

/** Approval card copy (Figma C1): `<Bot> wants to send this from your Gmail.` */
export function approvalDescription(
  botName: string,
  a: Pick<ApprovalView, "actionClass" | "toolName" | "input">,
): string {
  const coding = codingApproval(a);
  if (coding) {
    const agent = coding.place.agent ? CODING_AGENT_LABELS[coding.place.agent] : "The Coding Agent";
    const on = coding.place.computer ? ` on ${visibleText(coding.place.computer)}` : "";
    if (coding.kind === "task")
      return `${botName} wants to start ${coding.place.agent ? agent : "a Coding Agent"}${on}.`;
    return `${agent} wants to ${coding.kind === "command" ? "run this command" : "do this"}${on}.`;
  }
  if (a.toolName === "send_email") return `${botName} wants to send this from its email address.`;
  // The rows of a Trigger show its account.
  const account = isTriggerChange(a.toolName) ? null : accountLine(a);
  if (account) return account;
  const app = appName(a);
  if (a.toolName === "create_trigger") {
    const slug = (a.input as { app?: unknown } | null)?.app;
    return `${botName} wants to start work when this happens in ${typeof slug === "string" ? triggerApp(slug) : "an App"}.`;
  }
  if (isRoutineChange(a.toolName) || isTriggerChange(a.toolName)) return `${botName} wants to make this change.`;
  switch (a.actionClass) {
    case "send":
      return `${botName} wants to send this${app ? ` from your ${app}` : ""}.`;
    case "destructive":
      return `${botName} wants to delete this${app ? ` in ${app}` : ""}.`;
    case "spend":
      return `${botName} wants to spend money on this.`;
    case "execute":
      return `${botName} wants to run this.`;
    case "write":
      return `${botName} wants to make this change${app ? ` in ${app}` : ""}.`;
    default:
      return `${botName} wants to do this.`;
  }
}

/** Docked Approval copy (Figma C7): `Send from your Gmail.` */
export function dockedDescription(a: Pick<ApprovalView, "actionClass" | "toolName" | "input">): string {
  const app = appName(a);
  if (accountQuestion(a)) return "Open the card to select an account.";
  if (mustReadApproval(a.toolName)) return "Open the card to see all values.";
  const account = accountLine(a);
  if (account) return account;
  switch (a.actionClass) {
    case "send":
      return app ? `Send from your ${app}.` : "Send this.";
    case "destructive":
      return app ? `Delete in ${app}.` : "Delete this.";
    case "spend":
      return "Spend money.";
    case "execute":
      return "Run this.";
    case "write":
      return app ? `Change in ${app}.` : "Change this.";
    default:
      return "Approve this.";
  }
}

const APP_NAMES: Record<string, string> = {
  gmail: "Gmail",
  googlecalendar: "Google Calendar",
  github: "GitHub",
  linear: "Linear",
  slack: "Slack",
  notion: "Notion",
};

function appName(a: Pick<ApprovalView, "toolName" | "input">): string | null {
  const slug = (appCall(a)?.slug ?? a.toolName).toLowerCase().split(/[_.-]/)[0] ?? "";
  return APP_NAMES[slug] ?? null;
}

/** An App tool runs through one Duck Bot tool: the real tool and its values are inside the input. */
function appCall({ toolName, input }: Pick<ApprovalView, "toolName" | "input">) {
  if (toolName !== APP_APPROVAL_TOOL && toolName !== APP_TOOL) return null;
  if (!input || typeof input !== "object") return null;
  // The line above the values shows the account.
  const {
    slug,
    arguments: values,
    account: _account,
    accountOf: _accountOf,
    ...others
  } = input as Record<string, unknown>;
  return typeof slug === "string" ? { slug, values, others } : null;
}

/** The App logo and the action of the server call (M97). Keep the full summary for other tools. */
export function approvalApp(a: Pick<ApprovalView, "toolName" | "input">) {
  const call = appCall(a);
  return call && approvalAccount(a.input) ? appAction(call.slug) : null;
}

function appAction(slug: string) {
  const [toolkit = "", ...action] = slug.toLowerCase().split("_");
  return { toolkit, action: fieldLabel(action.join("_")) || slug };
}

/** `GMAIL_SEND_EMAIL` shows as App `Gmail` and Action `Send email`, then each value of the call. */
function appDetails(a: Pick<ApprovalView, "toolName" | "input">): ApprovalDetail[] | null {
  const call = appCall(a);
  if (!call) return null;
  const { toolkit, action } = appAction(call.slug);
  return [
    { label: "App", value: appName(a) ?? fieldLabel(toolkit) },
    { label: "Action", value: action },
    ...approvalDetails(call.values),
    ...approvalDetails(call.others),
  ];
}

const NOT_KNOWN = "Not known";

/** An MCP tool runs through one Duck Bot tool: the server and the real tool, then each value of the call. */
function mcpDetails({ toolName, input }: Pick<ApprovalView, "toolName" | "input">): ApprovalDetail[] | null {
  if (toolName !== MCP_RUN_TOOL || !input || typeof input !== "object") return null;
  const { server, name, arguments: values } = input as Record<string, unknown>;
  const text = (value: unknown) => (typeof value === "string" ? visibleText(value) : NOT_KNOWN);
  return [
    { label: "Server", value: text(server) },
    { label: "Tool", value: text(name) },
    // The names of the values come from the tool call: they never look like a row of the server.
    ...approvalDetails(values).map((row) =>
      row.label === "Server" || row.label === "Tool" ? { ...row, label: `Input ${row.label.toLowerCase()}` } : row,
    ),
  ];
}

/**
 * Shows characters that hide or reorder text (control, zero-width, right-to-left) as codes, so the
 * card shows the same command that runs.
 */
export function visibleText(text: string): string {
  return text.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, (c) =>
    c === "\n" || c === "\t" ? c : `\\u{${c.codePointAt(0)!.toString(16)}}`,
  );
}

function folderText(folder: string | null): string {
  return folder ? visibleText(folder.replace(/^@bot(?=\/|$)/, "Private folder of this Bot")) : NOT_KNOWN;
}

function accountText({ account, agent }: CodingPlace): string {
  switch (account) {
    case "api_key":
      return "Your API key";
    case "local_login":
      return `Your ${agent ? CODING_AGENT_LABELS[agent] : "Coding Agent"} sign-in on this computer`;
    case "instabox_secret":
      return "Your API key in Instabox";
    case "agent_vault":
      return "Your key in Agent Vault";
    default:
      return NOT_KNOWN;
  }
}

/** Every value of a Coding Agent Approval, never cut. A value that the server does not know says so. */
export function codingDetails(a: Pick<ApprovalView, "toolName" | "input">): ApprovalDetail[] {
  const coding = codingApproval(a);
  if (!coding) return [];
  const { kind, text, values, complete, place } = coding;
  const label = kind === "task" ? "Task" : kind === "command" ? "Command" : "Request";
  const readOnly = kind === "task" && (a.input as { readOnly?: unknown }).readOnly === true;
  return [
    text ? { label, value: visibleText(text), code: true } : { label, value: NOT_KNOWN },
    ...(text && !complete ? [{ label: `Rest of the ${label.toLowerCase()}`, value: NOT_KNOWN }] : []),
    ...(text && text.length > 1000
      ? [{ label: "Length", value: `${text.length.toLocaleString("en")} characters` }]
      : []),
    // The names come from the tool call too: `Input` keeps them apart from the rows of the server.
    ...Object.entries(values).map(([key, value]) => ({
      label: `Input ${visibleText(key)}`,
      value: visibleText(typeof value === "string" ? value : JSON.stringify(value, null, 2)),
      code: true,
    })),
    ...(readOnly ? [{ label: "Access", value: "Read only" }] : []),
    { label: "Computer", value: place.computer ? visibleText(place.computer) : NOT_KNOWN },
    // The Coding Agent can change its folder during the Run: the label says which folder this is.
    { label: kind === "task" ? "Folder" : "Run folder", value: folderText(place.folder) },
    ...(place.actionFolder ? [{ label: `${label} folder`, value: folderText(place.actionFolder) }] : []),
    {
      label: "Branch",
      value: !place.branch
        ? NOT_KNOWN
        : place.branch.kind === "name"
          ? visibleText(place.branch.name)
          : place.branch.kind === "new"
            ? "A new branch for this Run"
            : "No branch",
    },
    { label: "Account", value: accountText(place) },
  ];
}

/** Every value of a request, never cut, redacted on the server. The same rows in chat and on Desk. */
export function approvalRows(a: Pick<ApprovalView, "toolName" | "input">, botName: string): ApprovalDetail[] {
  if (isTriggerChange(a.toolName)) return triggerDetails(a.input, botName);
  if (isRoutineChange(a.toolName)) return routineDetails(a.input);
  return a.toolName === "coding_agent"
    ? codingDetails(a)
    : (appDetails(a) ?? mcpDetails(a) ?? approvalDetails(a.input));
}

/** `emailThreadId` and `email_thread_id` → `Email thread id`. */
function fieldLabel(key: string): string {
  const words = visibleText(key)
    .replace(/_/g, " ")
    .replace(/([a-z0-9])([A-Z])/g, (_m, before: string, next: string) => `${before} ${next.toLowerCase()}`);
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Clear labels for fields of known tools. All other fields show their own name. */
const FIELD_LABELS: Record<string, string> = {
  recipient_email: "To",
  recipient: "To",
  extra_recipients: "Also to",
  emailThreadId: "Reply in email thread",
  message_body: "Message",
};

/** Each input field of a tool with no labels of its own. An empty value also shows. */
export function approvalDetails(input: unknown): ApprovalDetail[] {
  if (input === null || input === undefined) return [];
  const fields: Array<[string, unknown]> =
    typeof input === "object" && !Array.isArray(input) ? Object.entries(input) : [["value", input]];
  const plain = new Set(fields.map(([key]) => fieldLabel(key)));
  return fields.map(([key, value]) => {
    const known = Object.hasOwn(FIELD_LABELS, key) ? FIELD_LABELS[key] : undefined;
    // Two rows never get the same label because of this list.
    const label = known && !plain.has(known) ? known : fieldLabel(key);
    if (value === null) return { label, value: "None" };
    if (value === "") return { label, value: "Empty" };
    const text = visibleText(typeof value === "object" ? JSON.stringify(value, null, 2) : String(value));
    return { label, value: text, ...(typeof value === "object" || /\n/.test(text) ? { code: true } : {}) };
  });
}

const NO_ACTION: Record<Approval["actionClass"], string> = {
  read: "nothing was read",
  write: "nothing changed",
  send: "nothing was sent",
  execute: "nothing ran",
  spend: "nothing was spent",
  destructive: "nothing was deleted",
};

/** The User approved, but the action did not run. */
const NOT_RUN: Record<NonNullable<ApprovalView["closedBy"]>, string> = {
  message: "you sent a new message",
  stop: "you stopped the work",
  ended: "the work ended first",
  late: "the work could not continue in 24 hours",
  loading: "the action did not run",
};

/** What the server saved for an answered or expired Approval. One text for chat, Desk, and mobile. */
export function approvalResult(
  a: Pick<ApprovalView, "status" | "toolName" | "actionClass" | "summary" | "input" | "closedBy">,
): string {
  const newRoutine = routineCard(a) !== null;
  const question = accountQuestion(a);
  if (question && a.status !== "expired") {
    const account = question.accounts.find((x) => x.id === question.account);
    if (a.status === "approved" && account)
      return `You selected ${visibleText(appAccountText(account) ?? `your ${question.app} account`)}`;
    const why = a.closedBy && a.closedBy !== "late" && a.closedBy !== "loading" ? NOT_RUN[a.closedBy] : null;
    return why ? `No account selected · ${why.charAt(0).toUpperCase()}${why.slice(1)}` : "No account selected";
  }
  const outcome = newRoutine
    ? "no Routine was created"
    : isRoutineChange(a.toolName) || isTriggerChange(a.toolName)
      ? "nothing changed"
      : NO_ACTION[a.actionClass];
  const sentence = `${outcome.charAt(0).toUpperCase()}${outcome.slice(1)}`;
  if (a.status === "approved") {
    if (newRoutine) return "Routine created";
    if (!a.closedBy) return `You approved · ${a.summary}`;
    // A Coding Agent can have the answer and not confirm it.
    if (a.closedBy === "ended" && a.toolName === "coding_agent")
      return "You approved, but the Coding Agent did not confirm it · The action may not have run";
    return `You approved, but ${NOT_RUN[a.closedBy]} · ${sentence}`;
  }
  if (a.status === "expired") return `No answer in 24 hours, so ${outcome}.`;
  switch (a.closedBy) {
    case "message":
      return "Not approved · You sent a new message";
    case "stop":
      return "Not approved · You stopped the work";
    case "ended":
      return "Not approved · The work ended";
    case "late":
    case "loading":
      return "Not approved";
    default:
      return newRoutine ? "No Routine was created" : `You denied · ${sentence}`;
  }
}

/**
 * Every value of a Routine change, never cut: the instructions, the schedule, the timezone, and
 * the full address of Watch-before-wake. A changed value has the label `New …`.
 */
export function routineDetails(input: unknown): ApprovalDetail[] {
  if (!input || typeof input !== "object") return [];
  const { routine, ...changes } = input as Record<string, unknown>;
  const saved = (routine && typeof routine === "object" ? routine : null) as Record<string, unknown> | null;
  const rows: Array<[key: string, label: string]> = [
    ["title", "Name"],
    ["prompt", "Instructions"],
    ["schedule", "Schedule"],
    ["timezone", "Timezone"],
    ["watchUrl", "Only runs when this page changes"],
    ["execution", "Runs on"],
  ];
  const out: { label: string; value: string }[] = [];
  for (const [key, label] of rows) {
    const value = changes[key] ?? saved?.[key];
    if (typeof value !== "string" || !value) continue;
    const changed = saved !== null && changes[key] !== undefined && changes[key] !== saved[key];
    out.push({
      label: changed ? `New ${label.toLowerCase()}` : label,
      value:
        key === "schedule"
          ? scheduleText(value)
          : key === "execution"
            ? value.charAt(0).toUpperCase() + value.slice(1)
            : value,
    });
  }
  const labelled = new Set(rows.map(([key]) => key));
  const others = Object.entries({ ...saved, ...changes }).filter(([key, value]) => !labelled.has(key) && value != null);
  return [...out, ...approvalDetails(Object.fromEntries(others))];
}

/** Every value of a Trigger change, never cut: the App, the event, the Bot, and what the Bot does. */
export function triggerDetails(input: unknown, botName: string): ApprovalDetail[] {
  if (!input || typeof input !== "object") return [];
  const { trigger, triggerId: _id, ...created } = input as Record<string, unknown>;
  const {
    title,
    app,
    event,
    prompt,
    debounceMs,
    status,
    account: _account,
    accountOf: _of,
    ...others
  } = {
    ...created,
    ...(trigger && typeof trigger === "object" ? (trigger as Record<string, unknown>) : {}),
  };
  const account = approvalAccount(input);
  const row = (label: string, value: unknown) =>
    typeof value === "string" && value ? [{ label, value: visibleText(value) }] : [];
  return [
    ...row("Name", title),
    ...row("App", typeof app === "string" ? triggerApp(app) : null),
    ...row("Account", account && appAccountText(account)),
    ...row("Event", event),
    ...row("Bot", botName),
    ...row("What the Bot does", prompt),
    ...row("Starts at most", typeof debounceMs === "number" ? debounceText(debounceMs) : null),
    ...row("Status now", typeof status === "string" ? fieldLabel(status) : null),
    ...approvalDetails(others),
  ];
}

function triggerApp(slug: string): string {
  return APP_NAMES[slug.toLowerCase()] ?? fieldLabel(slug);
}

function debounceText(ms: number): string {
  if (ms === 0) return "Each time the event occurs";
  return ms === 60_000 ? "Once each minute" : `Once each ${(ms / 1000).toLocaleString("en")} seconds`;
}

/** `Every weekday at 07:00`. A schedule that these words cannot fully describe shows its exact text. */
export function scheduleText(expression: string): string {
  const [minute = "", hour = "", ...days] = expression.trim().split(/\s+/);
  const words = describeSchedule(expression);
  if (words === "Custom schedule" || words === "Some days each week") return `${words} (${expression})`;
  if (hour === "*" && days.every((d) => d === "*")) return `${words} at minute ${minute}`;
  if (!/^\d+$/.test(hour) || !/^\d+$/.test(minute)) return `${words} (${expression})`;
  return `${words} at ${hour.padStart(2, "0")}:${minute.padStart(2, "0")}`;
}

/** Email send preview fields, when the Approval is an email send. */
export function emailPreview(
  a: Pick<ApprovalView, "actionClass" | "input" | "toolName">,
): { to: string; subject: string; body: string; bodyKey: string; details: ApprovalDetail[] } | null {
  if (a.actionClass !== "send" || !/mail/i.test(a.toolName) || !a.input || typeof a.input !== "object") return null;
  const i = a.input as Record<string, unknown>;
  const bodyKey = ["body", "text", "message"].find((k) => typeof i[k] === "string");
  if (typeof i["to"] !== "string" || !bodyKey) return null;
  const { to: _to, subject, [bodyKey]: _body, ...others } = i;
  return {
    to: visibleText(i["to"]),
    subject: typeof subject === "string" ? visibleText(subject) : "",
    body: i[bodyKey] as string,
    bodyKey,
    details: approvalDetails(others),
  };
}
