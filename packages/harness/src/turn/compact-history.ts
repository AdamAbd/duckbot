import { CONTEXT_OVERFLOW_CODE, type ChatMiddleware, type ModelMessage } from "@tanstack/ai";
import type { MessageOrigin } from "./messages";

/**
 * Estimated tokens of the messages in one Model request. The system prompts, the tools, and the answer are not in
 * this number. The estimate can be too low, so the limit stays far below a context window of 200,000 tokens.
 */
export const MAX_HISTORY_TOKENS = 120_000;

/** When the chat passes the limit, shorten it to about 60% so later turns keep the same prefix. */
export const COMPACTION_TARGET_RATIO = 0.6;

/** The size after a Model refused the request, so that a context window of 32,000 tokens also works. */
export const RETRY_TOKENS = 20_000;

/** Enough for the calls of one turn, so a Bot keeps what it found in its current work. */
const RECENT_TOOL_RESULTS = 25;

/** A picture or a PDF has a cost of its own. The length of its base64 text says nothing about it. */
const FILE_TOKENS = 2_000;

export const TOOL_RESULT_STUB = "[Old tool result removed. Call the tool again if you need it.]";

export function evictionMarker(count: number): string {
  return `[Duck Bot removed ${count} older messages from this request. The User can still see them.]`;
}

export function messageTokens({ content, toolCalls }: ModelMessage): number {
  let chars = toolCalls?.length ? JSON.stringify(toolCalls).length : 0;
  let files = 0;
  if (typeof content === "string") chars += content.length;
  else
    for (const part of content ?? []) {
      if (part.type === "text") chars += part.content.length;
      else files += 1;
    }
  return Math.ceil(chars / 4) + files * FILE_TOKENS;
}

const STUB_TOKENS = messageTokens({ role: "tool", content: TOOL_RESULT_STUB, toolCallId: "x" });

/**
 * Saved compaction cut for one thread. Holds only positions, IDs, and counts — never message text.
 * We do not use `@tanstack/ai-compaction`'s checkpoint because its checkpoint stores the full
 * `compactedMessages` text and hashes the entire prefix on every request.
 */
export interface CompactionRecord {
  v: 1;
  /** Model key (`vendor:model`) that wrote this record, or null. */
  model: string | null;
  /** Effective token limit for this record (reduced after an overflow refusal). */
  maxTokens: number;
  /** True when `maxTokens` was lowered after a context-overflow refusal. */
  overflow: boolean;
  /** Persisted `seq` of the first kept message, or null when only tool results were cleared. */
  firstKeptSeq: number | null;
  /** Persisted `id` of the first kept message, used to verify the cut is still intact. */
  firstKeptMessageId: string | null;
  /** Number of omitted older messages shown in the fixed eviction marker. */
  evictedCount: number;
  /** Persisted `seq` of the last message whose tool results were cleared, or null. */
  clearedThroughSeq: number | null;
  /** Persisted `id` of the message at `clearedThroughSeq`. */
  clearedThroughMessageId: string | null;
  /** Last cleared `toolCallId` inside `clearedThroughMessageId`. */
  clearedThroughToolCallId: string | null;
}

export interface CompactionInfo {
  before: number;
  after: number;
  messagesBefore: number;
  messagesAfter: number;
  reason: "threshold" | "forced";
}

const isNonNegInt = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0;
const isPosInt = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v > 0;
const isNonEmptyStr = (v: unknown): v is string => typeof v === "string" && v.length > 0;

/** Validate an untrusted stored compaction record. Returns `null` for missing, old, broken, or impossible data. */
export function parseCompactionRecord(value: unknown): CompactionRecord | null {
  if (!value || typeof value !== "object") return null;
  const r = value as Record<string, unknown>;
  if (r.v !== 1) return null;
  if (r.model !== null && !isNonEmptyStr(r.model)) return null;
  if (!isPosInt(r.maxTokens)) return null;
  if (typeof r.overflow !== "boolean") return null;
  if (!isNonNegInt(r.evictedCount)) return null;

  const hasEviction = r.firstKeptSeq !== null || r.firstKeptMessageId !== null;
  if (hasEviction) {
    if (!isNonNegInt(r.firstKeptSeq) || !isNonEmptyStr(r.firstKeptMessageId) || r.evictedCount <= 0) return null;
  } else if (r.evictedCount !== 0) {
    return null;
  }

  const hasClear =
    r.clearedThroughSeq !== null || r.clearedThroughMessageId !== null || r.clearedThroughToolCallId !== null;
  if (hasClear) {
    if (
      !isNonNegInt(r.clearedThroughSeq) ||
      !isNonEmptyStr(r.clearedThroughMessageId) ||
      !isNonEmptyStr(r.clearedThroughToolCallId)
    ) {
      return null;
    }
  }

  if (!hasEviction && !hasClear && !r.overflow) return null;
  if (
    typeof r.firstKeptSeq === "number" &&
    typeof r.clearedThroughSeq === "number" &&
    r.clearedThroughSeq < r.firstKeptSeq
  ) {
    return null;
  }

  return {
    v: 1,
    model: r.model as string | null,
    maxTokens: r.maxTokens,
    overflow: r.overflow,
    firstKeptSeq: r.firstKeptSeq as number | null,
    firstKeptMessageId: r.firstKeptMessageId as string | null,
    evictedCount: r.evictedCount,
    clearedThroughSeq: r.clearedThroughSeq as number | null,
    clearedThroughMessageId: r.clearedThroughMessageId as string | null,
    clearedThroughToolCallId: r.clearedThroughToolCallId as string | null,
  };
}

interface ActiveCut {
  firstKeptSeq: number | null;
  firstKeptMessageId: string | null;
  evictBeforeIndex: number;
  evictedCount: number;
  /** `evictedCount` at `firstKeptSeq`. A cut inside the current turn is not in the record. */
  savedEvictedCount: number;
  clearedThroughSeq: number | null;
  clearedThroughMessageId: string | null;
  clearedThroughToolCallId: string | null;
  clearedToolCallIds: Set<string>;
  maxTokens: number;
  overflow: boolean;
}

function sumTokens(messages: readonly ModelMessage[]): number {
  let total = 0;
  for (const m of messages) total += messageTokens(m);
  return total;
}

function originOf(origins: ReadonlyArray<MessageOrigin | null> | undefined, index: number): MessageOrigin | undefined {
  if (!origins || index < 0 || index >= origins.length) return undefined;
  return origins[index] ?? undefined;
}

function applyCut(
  body: readonly ModelMessage[],
  cut: ActiveCut,
  origins?: ReadonlyArray<MessageOrigin | null>,
): { kept: ModelMessage[]; keptStart: number; changed: boolean } {
  let start = 0;
  if (cut.firstKeptSeq !== null && origins) {
    while (start < body.length) {
      const seq = originOf(origins, start)?.seq;
      if (seq !== undefined && seq < cut.firstKeptSeq) start += 1;
      else break;
    }
  }
  if (cut.evictBeforeIndex > start) start = Math.min(cut.evictBeforeIndex, body.length);

  let changed = start > 0 || cut.evictedCount > 0;
  let passedClearedCallInSeq = false;
  const kept: ModelMessage[] = [];
  for (let i = start; i < body.length; i += 1) {
    const m = body[i]!;
    if (m.role !== "tool") {
      kept.push(m);
      continue;
    }
    let stub = m.toolCallId !== undefined && cut.clearedToolCallIds.has(m.toolCallId);
    if (!stub && cut.clearedThroughSeq !== null && origins) {
      const seq = originOf(origins, i)?.seq;
      if (seq !== undefined && seq < cut.clearedThroughSeq) {
        stub = true;
      } else if (seq !== undefined && seq === cut.clearedThroughSeq && !passedClearedCallInSeq) {
        stub = true;
        if (m.toolCallId === cut.clearedThroughToolCallId) passedClearedCallInSeq = true;
      }
    }
    if (stub && m.content !== TOOL_RESULT_STUB) {
      changed = true;
      kept.push({ ...m, content: TOOL_RESULT_STUB });
    } else {
      kept.push(m);
    }
  }
  return { kept, keptStart: start, changed };
}

/** Find a safe eviction cut index in `kept` that brings tokens to `<= targetTokens`. */
function chooseEvictionCut(
  kept: readonly ModelMessage[],
  keptStart: number,
  tokenSizes: readonly number[],
  headTokens: number,
  previousEvicted: number,
  targetTokens: number,
  forceOne: boolean,
  lastCut: number,
  origins?: ReadonlyArray<MessageOrigin | null>,
  pendingToolCallIds?: ReadonlySet<string>,
): number {
  if (kept.length <= 1) return 0;

  // Always keep at least the last message; if trailing tool results exist, keep their owning assistant message too.
  let maxCut = Math.min(kept.length - 1, lastCut);
  while (maxCut > 0 && kept[maxCut]?.role === "tool") maxCut -= 1;

  // Never evict a message that holds a tool call waiting for Approval.
  if (pendingToolCallIds && pendingToolCallIds.size > 0) {
    for (let i = 0; i < maxCut; i += 1) {
      const m = kept[i]!;
      if (m.role === "assistant" && m.toolCalls?.some((c) => pendingToolCallIds.has(c.id))) {
        maxCut = i;
        break;
      }
    }
  }
  if (maxCut <= 0) return 0;

  let remaining = 0;
  for (const s of tokenSizes) remaining += s;

  let cut = 0;
  const fits = (c: number, rem: number) => {
    const markerCost =
      previousEvicted + c > 0 ? messageTokens({ role: "user", content: evictionMarker(previousEvicted + c) }) : 0;
    return headTokens + markerCost + rem <= targetTokens;
  };

  while (cut < maxCut && (!fits(cut, remaining) || (forceOne && cut === 0))) {
    remaining -= tokenSizes[cut]!;
    cut += 1;
  }
  if (cut === 0) return 0;

  // Never start the kept tail on a tool result.
  while (cut < maxCut && kept[cut]?.role === "tool") cut += 1;

  // Align to a persisted message boundary (`seq`) so reloading `seq >= firstKeptSeq` produces the exact same prefix.
  if (origins && cut > 0 && cut < kept.length) {
    const seqAt = originOf(origins, keptStart + cut)?.seq;
    const seqPrev = originOf(origins, keptStart + cut - 1)?.seq;
    if (seqAt !== undefined && seqAt === seqPrev) {
      let forward = cut;
      while (forward < maxCut && originOf(origins, keptStart + forward)?.seq === seqAt) forward += 1;
      if (forward <= maxCut && originOf(origins, keptStart + forward)?.seq !== seqAt) {
        cut = forward;
      } else {
        let backward = cut;
        while (backward > 0 && originOf(origins, keptStart + backward - 1)?.seq === seqAt) backward -= 1;
        cut = backward;
      }
    }
  }

  // Final guard: never leave a tool result after `cut` whose tool call was evicted before `cut`.
  while (cut > 0) {
    const evictedCalls = new Set<string>();
    for (let i = 0; i < cut; i += 1) {
      const m = kept[i]!;
      if (m.role === "assistant") {
        for (const c of m.toolCalls ?? []) evictedCalls.add(c.id);
      }
    }
    let orphan = false;
    for (let i = cut; i < kept.length; i += 1) {
      const m = kept[i]!;
      if (m.role === "tool" && m.toolCallId && evictedCalls.has(m.toolCallId)) {
        orphan = true;
        break;
      }
    }
    if (!orphan) break;
    cut -= 1;
    while (cut > 0 && kept[cut]?.role === "tool") cut -= 1;
  }

  return cut;
}

export interface CompactHistoryOptions {
  /** Pinned first message that always stays (for example the instructions of a copied Bot). */
  pinned?: string | undefined;
  /** Token limit for the current Model (defaults to `MAX_HISTORY_TOKENS`). */
  maxTokens?: number | undefined;
  /** Model key (`vendor:model`) for the current attempt. */
  modelKey?: string | null | undefined;
  /** Persisted message identity parallel to the initial `ModelMessage[]` (excluding `pinned`). */
  origins?: ReadonlyArray<MessageOrigin | null> | undefined;
  /** Tool call IDs waiting for Approval that must never be evicted. */
  pendingToolCallIds?: ReadonlySet<string> | undefined;
  /** Validated saved record for this thread, if any. */
  record?: CompactionRecord | null | undefined;
  /** Persist an updated record (omitted for read-only / background / Backup attempts). */
  saveRecord?: ((record: CompactionRecord) => void | Promise<void>) | undefined;
  /** Called for each Model call with the `seq` of the first saved message that the Model gets. */
  onView?: ((firstSeq: number | undefined) => void) | undefined;
  /** Called only when Duck Bot actually shortens the chat. */
  onCompact: (info: CompactionInfo) => void;
}

/**
 * Keeps the request of a long chat below the limit of the Model while keeping the prefix
 * byte-for-byte identical between requests that do not compact. Changes only `providerMessages`:
 * the saved chat never changes.
 */
export function compactHistory(options: CompactHistoryOptions): ChatMiddleware {
  const modelLimit = options.maxTokens ?? MAX_HISTORY_TOKENS;
  const initial = options.record ?? null;
  // Only a refusal of this Model makes the limit lower. The limit of an earlier, smaller Model does not stay.
  const effectiveInitialLimit = initial?.overflow ? Math.min(modelLimit, initial.maxTokens) : modelLimit;
  // The work of the current turn starts after the last User message of the saved chat.
  let currentTurn: number | null = null;

  const active: ActiveCut = {
    firstKeptSeq: initial?.firstKeptSeq ?? null,
    firstKeptMessageId: initial?.firstKeptMessageId ?? null,
    evictBeforeIndex: 0,
    evictedCount: initial?.evictedCount ?? 0,
    savedEvictedCount: initial?.evictedCount ?? 0,
    clearedThroughSeq: initial?.clearedThroughSeq ?? null,
    clearedThroughMessageId: initial?.clearedThroughMessageId ?? null,
    clearedThroughToolCallId: initial?.clearedThroughToolCallId ?? null,
    clearedToolCallIds: new Set(),
    maxTokens: effectiveInitialLimit,
    overflow: initial?.overflow ?? false,
  };

  let overflowRetriedIteration = -1;
  let forceNext = false;

  return {
    name: "duckbot-compaction",
    onModelError(ctx, error) {
      if (error.code !== CONTEXT_OVERFLOW_CODE || overflowRetriedIteration === ctx.iteration) return;
      overflowRetriedIteration = ctx.iteration;
      forceNext = true;
      ctx.retry();
    },
    async onConfig(ctx, config) {
      if (ctx.phase === "init") return;
      const force = forceNext;
      forceNext = false;

      const source = config.providerMessages ?? config.messages;
      const head = options.pinned && source[0]?.content === options.pinned ? source.slice(0, 1) : [];
      const body = source.slice(head.length);
      currentTurn ??= body.map((m) => m.role).lastIndexOf("user");
      const view = (start: number) => {
        let i = start;
        while (i < body.length && originOf(options.origins, i)?.seq === undefined) i += 1;
        options.onView?.(originOf(options.origins, i)?.seq);
      };
      const headTokens = sumTokens(head);

      const applied = applyCut(body, active, options.origins);
      const kept = applied.kept;
      view(applied.keptStart);
      const markerMsg =
        active.evictedCount > 0 ? [{ role: "user" as const, content: evictionMarker(active.evictedCount) }] : [];
      const currentView = [...head, ...markerMsg, ...kept];
      const before = sumTokens(currentView);

      if (!force && before <= active.maxTokens) {
        return applied.changed ? { providerMessages: currentView } : undefined;
      }

      const reason: CompactionInfo["reason"] = force ? "forced" : "threshold";
      const nextLimit = force ? Math.max(1_000, Math.min(RETRY_TOKENS, Math.floor(before / 2))) : active.maxTokens;
      const targetTokens = Math.max(1_000, Math.floor(nextLimit * COMPACTION_TARGET_RATIO));

      const working = [...kept];
      const sizes = working.map(messageTokens);
      const toolIndices = working.flatMap((m, i) => (m.role === "tool" ? [i] : []));
      // The Bot still needs what it found in the current turn, so old chat goes before these results.
      const turnStart = Math.max(0, currentTurn - applied.keptStart);
      const keepBoundary = Math.max(0, toolIndices.length - RECENT_TOOL_RESULTS);
      let total = before;
      let clearedAny = false;
      let lastSaved: { id: string; seq: number; toolCallId: string } | null = null;

      const clearResults = (currentWork: boolean) => {
        for (const [t, idx] of toolIndices.entries()) {
          const msg = working[idx]!;
          if (msg.content === TOOL_RESULT_STUB) continue;
          const outsideRecent = t < keepBoundary;
          if (!outsideRecent && !currentWork && idx > turnStart) break;
          const keepLast = t === toolIndices.length - 1 && !force && total <= nextLimit;
          if (!outsideRecent && (total <= targetTokens || keepLast)) break;
          working[idx] = { ...msg, content: TOOL_RESULT_STUB };
          total -= sizes[idx]! - STUB_TOKENS;
          sizes[idx] = STUB_TOKENS;
          clearedAny = true;
          if (!msg.toolCallId) continue;
          active.clearedToolCallIds.add(msg.toolCallId);
          const origin = originOf(options.origins, applied.keptStart + idx);
          if (origin?.id !== undefined && origin.seq !== undefined)
            lastSaved = { id: origin.id, seq: origin.seq, toolCallId: msg.toolCallId };
        }
      };
      let evictedNow = 0;
      const evict = (lastCut: number) => {
        const forceOne = force && !clearedAny && evictedNow === 0;
        if (total <= targetTokens && !forceOne) return;
        const cut = chooseEvictionCut(
          working.slice(evictedNow),
          applied.keptStart + evictedNow,
          sizes.slice(evictedNow),
          headTokens,
          active.evictedCount + evictedNow,
          targetTokens,
          forceOne,
          lastCut - evictedNow,
          options.origins,
          options.pendingToolCallIds,
        );
        for (let i = evictedNow; i < evictedNow + cut; i += 1) total -= sizes[i]!;
        evictedNow += cut;
      };

      // 1. Old tool results. 2. The oldest messages, up to the current turn.
      clearResults(false);
      evict(turnStart);
      // 3. Only when the current turn alone is too long: its own results, and then its oldest messages.
      if (total > nextLimit || (force && !clearedAny && evictedNow === 0)) {
        clearResults(true);
        evict(working.length);
      }

      const savedClear = lastSaved as { id: string; seq: number; toolCallId: string } | null;
      if (savedClear) {
        active.clearedThroughSeq = savedClear.seq;
        active.clearedThroughMessageId = savedClear.id;
        active.clearedThroughToolCallId = savedClear.toolCallId;
      }

      if (!clearedAny && evictedNow === 0) {
        return applied.changed ? { providerMessages: currentView } : undefined;
      }

      const finalKept = evictedNow > 0 ? working.slice(evictedNow) : working;
      if (evictedNow > 0) view(applied.keptStart + evictedNow);
      if (evictedNow > 0) {
        active.evictedCount += evictedNow;
        const origin = originOf(options.origins, applied.keptStart + evictedNow);
        if (origin?.id !== undefined && origin.seq !== undefined) {
          active.firstKeptSeq = origin.seq;
          active.firstKeptMessageId = origin.id;
          active.savedEvictedCount = active.evictedCount;
          active.evictBeforeIndex = 0;
        } else {
          // No persisted seq (e.g., unit test without seq or ephemeral in-turn messages): advance index cut.
          active.evictBeforeIndex = applied.keptStart + evictedNow;
        }
        if (
          active.clearedThroughSeq !== null &&
          active.firstKeptSeq !== null &&
          active.clearedThroughSeq < active.firstKeptSeq
        ) {
          active.clearedThroughSeq = null;
          active.clearedThroughMessageId = null;
          active.clearedThroughToolCallId = null;
        }
      }

      if (force) {
        active.maxTokens = nextLimit;
        active.overflow = true;
      }

      const finalMarker =
        active.evictedCount > 0 ? [{ role: "user" as const, content: evictionMarker(active.evictedCount) }] : [];
      const nextView = [...head, ...finalMarker, ...finalKept];
      const after = sumTokens(nextView);

      if (
        options.saveRecord &&
        (active.firstKeptSeq !== null || active.clearedThroughSeq !== null || active.overflow)
      ) {
        const record: CompactionRecord = {
          v: 1,
          model: options.modelKey ?? null,
          maxTokens: active.maxTokens,
          overflow: active.overflow,
          firstKeptSeq: active.firstKeptSeq,
          firstKeptMessageId: active.firstKeptMessageId,
          evictedCount: active.firstKeptSeq !== null ? active.savedEvictedCount : 0,
          clearedThroughSeq: active.clearedThroughSeq,
          clearedThroughMessageId: active.clearedThroughMessageId,
          clearedThroughToolCallId: active.clearedThroughToolCallId,
        };
        await options.saveRecord(record);
      }

      options.onCompact({
        before,
        after,
        messagesBefore: currentView.length,
        messagesAfter: nextView.length,
        reason,
      });

      return { providerMessages: nextView };
    },
  };
}
