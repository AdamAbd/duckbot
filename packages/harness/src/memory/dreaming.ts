import {
  DAY_MS,
  parseDreamPlan,
  type ActivityLogEntry,
  type Clock,
  type DreamPlan,
  type LongTermMemoryEntry,
  type MemoryChangelogEntry,
  type ProfileEntry,
  type ProfileProposal,
} from "@duckbot/domain";
import { chat, EventType, type AnyTextAdapter, type StreamChunk } from "@tanstack/ai";
import type { MemoryStore } from "./memory-store";

/**
 * Dreaming (harness.md "Dreaming"): once a day (03:00 local by default) the Background Model
 * reviews the last 24 hours of the Activity Log against related Long-term Memory and returns a
 * plan. The harness validates it and applies it: Long-term Memory changes go straight in (each
 * with undo in the Memory Changelog); Profile changes only become Profile Proposals.
 */

export const DREAM_MARKER = "Dreaming review";

export interface DreamInput {
  botName: string;
  activity: ActivityLogEntry[];
  memories: LongTermMemoryEntry[];
  profile: ProfileEntry[];
}

export type DreamPlanner = (input: DreamInput) => Promise<DreamPlan>;

const SYSTEM = `You maintain the memory of a personal assistant Bot. Read today's activity and the current memories.
Return JSON only: {"ops":[...],"summary":"one short sentence"}.
Ops: {"op":"add","content","reason"} for a new durable fact; {"op":"update","id","content","reason"} when a memory changed;
{"op":"delete","id","reason"} when a memory is wrong or stale; {"op":"propose-profile","key","value","reason"} for a stable
User preference (name, timezone, work hours, communication style). Never include keys, tokens, or passwords. Prefer few ops.`;

/** The user message the planner reads. The first line is a fixed marker (the Echo Model uses it). */
export function dreamPrompt(input: DreamInput): string {
  const lines = [DREAM_MARKER, `Bot: ${input.botName}`, "Activity:"];
  for (const a of input.activity) lines.push(`- [${a.kind}] ${a.summary}${a.detail ? ` (${a.detail})` : ""}`);
  lines.push("Memories:");
  for (const m of input.memories) lines.push(`- (${m.id}) ${m.content}`);
  lines.push("Profile:");
  for (const p of input.profile) lines.push(`- ${p.key}: ${p.value}`);
  return lines.join("\n").slice(0, 60_000);
}

/** Planner backed by the User's Background Model. */
export function modelDreamPlanner(adapter: AnyTextAdapter): DreamPlanner {
  return async (input) => {
    let text = "";
    const stream = chat({
      adapter,
      threadId: `dream_${crypto.randomUUID()}`,
      debug: false,
      systemPrompts: [SYSTEM],
      messages: [{ role: "user", content: dreamPrompt(input) }],
    }) as AsyncIterable<StreamChunk>;
    for await (const chunk of stream) {
      if (chunk.type === EventType.TEXT_MESSAGE_CONTENT) text += chunk.delta;
    }
    return parseDreamPlan(text);
  };
}

export interface DreamResult {
  status: "done" | "skipped-empty";
  changes: MemoryChangelogEntry[];
  proposals: ProfileProposal[];
  summary: string;
}

export async function runDreaming(deps: {
  store: MemoryStore;
  clock: Clock;
  botName: string;
  runId: string;
  plan: DreamPlanner;
  /** Queue a Profile Proposal card (ApprovalStore + Desk). */
  onProposal?: (proposal: ProfileProposal) => Promise<void>;
}): Promise<DreamResult> {
  const since = deps.clock.now().getTime() - DAY_MS;
  const activity = deps.store.activitySince(since).filter((a) => a.kind !== "dreaming");
  if (activity.length === 0) return { status: "skipped-empty", changes: [], proposals: [], summary: "" };

  const related = await deps.store.recall(activity.map((a) => a.summary).join("\n"), 20);
  const recent = await deps.store.longTerm(undefined, 20);
  const memories = [...new Map([...related, ...recent].map((m) => [m.id, m])).values()];
  const known = new Set(memories.map((m) => m.id));
  const plan = await deps.plan({ botName: deps.botName, activity, memories, profile: deps.store.profile() });

  const changes: MemoryChangelogEntry[] = [];
  const proposals: ProfileProposal[] = [];
  for (const op of plan.ops) {
    const reason = op.reason || "Dreaming";
    if (op.op === "add") {
      const added = await deps.store.addMemory(op.content, "dreaming", reason, deps.runId);
      if (added) changes.push(added.change);
    } else if (op.op === "update" && known.has(op.id)) {
      const change = await deps.store.updateMemory(op.id, op.content, "dreaming", reason, deps.runId);
      if (change) changes.push(change);
    } else if (op.op === "delete" && known.has(op.id)) {
      changes.push(await deps.store.deleteMemory(op.id, "dreaming", reason, deps.runId));
    } else if (op.op === "propose-profile") {
      const proposal = deps.store.createProposal({ key: op.key, value: op.value, reason: op.reason });
      if (proposal) {
        proposals.push(proposal);
        await deps.onProposal?.(proposal);
      }
    }
  }
  const n = changes.length;
  const summary = plan.summary || (n === 1 ? "1 change to long-term memory" : `${n} changes to long-term memory`);
  return { status: "done", changes, proposals, summary };
}

/** System prompt block: Profile (always) plus recalled Long-term Memory for this turn. */
export async function recallPrompt(store: MemoryStore, query: string, topK = 5): Promise<string | null> {
  const profile = store.profile();
  const memories = query.trim() ? await store.recall(query, topK) : [];
  if (profile.length === 0 && memories.length === 0) return null;
  const lines: string[] = [];
  if (profile.length > 0) {
    lines.push("About the User (Profile):");
    for (const p of profile) lines.push(`- ${p.key}: ${p.value}`);
  }
  if (memories.length > 0) {
    lines.push("Things you remember (Long-term Memory; may be outdated):");
    for (const m of memories) lines.push(`- ${m.content}`);
  }
  return lines.join("\n");
}
