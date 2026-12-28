import { z } from "zod";
import { DAY_MS } from "./clock";
import { Id, Timestamp } from "./ids";

/** Memory has three layers: Profile, Activity Log, and Long-term Memory (harness.md §3). */

export const ProfileEntry = z.object({
  key: z.string().min(1).max(80),
  value: z.string().min(1).max(2000),
  updatedAt: Timestamp,
});
export type ProfileEntry = z.infer<typeof ProfileEntry>;

export const ProfileProposalStatus = z.enum(["pending", "approved", "denied", "expired"]);

/** Proposed Profile edit from Dreaming; queued in Desk via `ApprovalStore`. */
export const ProfileProposal = z.object({
  id: Id,
  botId: Id,
  key: z.string().min(1).max(80),
  /** `null` proposes removing the key. */
  proposedValue: z.string().max(2000).nullable(),
  currentValue: z.string().max(2000).nullable(),
  reason: z.string().max(500),
  status: ProfileProposalStatus,
  createdAt: Timestamp,
  resolvedAt: Timestamp.nullable(),
});
export type ProfileProposal = z.infer<typeof ProfileProposal>;

/** Denying a Profile Proposal blocks the same proposal for 30 days. */
export const PROFILE_PROPOSAL_BLOCK_MS = 30 * DAY_MS;

export function isProposalBlocked(
  denied: ReadonlyArray<Pick<ProfileProposal, "key" | "proposedValue" | "status" | "resolvedAt">>,
  candidate: { key: string; proposedValue: string | null },
  now: Date,
): boolean {
  return denied.some(
    (p) =>
      p.status === "denied" &&
      p.key === candidate.key &&
      p.proposedValue === candidate.proposedValue &&
      p.resolvedAt !== null &&
      now.getTime() - new Date(p.resolvedAt).getTime() < PROFILE_PROPOSAL_BLOCK_MS,
  );
}

export const ActivityKind = z.enum([
  "message",
  "run",
  "tool",
  "approval",
  "memory",
  "routine",
  "trigger",
  "heartbeat",
  "dreaming",
]);
export type ActivityKind = z.infer<typeof ActivityKind>;

export const ActivityLogEntry = z.object({
  id: Id,
  botId: Id,
  /** Local calendar day `YYYY-MM-DD` in the User timezone. */
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  kind: ActivityKind,
  /** Redacted summary (the row title). Secret values are removed before storage. */
  summary: z.string().max(2000),
  /** Second line, for example `Approved` (Activity Milestone Timeline). */
  detail: z.string().max(200).default(""),
  /** The Approval of this entry still needs the User. */
  waiting: z.boolean().default(false),
  createdAt: Timestamp,
});
export type ActivityLogEntry = z.infer<typeof ActivityLogEntry>;

export const MemorySource = z.enum(["remember", "dreaming", "user"]);

export const LongTermMemoryEntry = z.object({
  id: Id,
  botId: Id,
  content: z.string().min(1).max(4000),
  source: MemorySource,
  /** Phase 2: shared with other Bots of the same User. */
  shared: z.boolean().default(false),
  createdAt: Timestamp,
  updatedAt: Timestamp,
});
export type LongTermMemoryEntry = z.infer<typeof LongTermMemoryEntry>;

export const MemoryChangeOp = z.enum(["add", "update", "delete"]);

/** Every change to Long-term Memory (and approved Profile Proposals) with one-click undo. */
export const MemoryChangelogEntry = z.object({
  id: Id,
  botId: Id,
  layer: z.enum(["long-term", "profile"]),
  op: MemoryChangeOp,
  targetId: z.string(),
  before: z.string().nullable(),
  after: z.string().nullable(),
  reason: z.string().max(500),
  source: MemorySource,
  createdAt: Timestamp,
  undoneAt: Timestamp.nullable(),
  /** Dreaming Run that made the change (Desk `dreaming` diff), when any. */
  runId: Id.nullable().default(null),
});
export type MemoryChangelogEntry = z.infer<typeof MemoryChangelogEntry>;

/** The inverse change that undoes one changelog entry. */
export function inverseChange(entry: Pick<MemoryChangelogEntry, "op" | "before" | "after" | "targetId">): {
  op: z.infer<typeof MemoryChangeOp>;
  targetId: string;
  value: string | null;
} {
  switch (entry.op) {
    case "add":
      return { op: "delete", targetId: entry.targetId, value: null };
    case "delete":
      return { op: "add", targetId: entry.targetId, value: entry.before };
    case "update":
      return { op: "update", targetId: entry.targetId, value: entry.before };
  }
}

export const MemoryExportFormat = z.enum(["json", "markdown"]);
export type MemoryExportFormat = z.infer<typeof MemoryExportFormat>;

// ---------------------------------------------------------------------------------------------
// M2 API shapes
// ---------------------------------------------------------------------------------------------

/** Dreaming settings of one Bot (Bot Panel `Memory` -> `Dreaming`). */
export const DreamingSettings = z.object({
  enabled: z.boolean().default(true),
  /** Local `HH:MM` in the User timezone. */
  time: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .default("03:00"),
});
export type DreamingSettings = z.infer<typeof DreamingSettings>;

/** Bot Panel `Memory` overview counts (D5). */
export const MemorySummary = z.object({
  profileCount: z.number().int().min(0),
  longTermCount: z.number().int().min(0),
  activityToday: z.number().int().min(0),
  pendingProposals: z.number().int().min(0),
  dreaming: DreamingSettings,
  lastDreamAt: Timestamp.nullable(),
});
export type MemorySummary = z.infer<typeof MemorySummary>;

/** The User edits Profile directly (`value: null` removes the key). Writes a changelog entry. */
export const SetProfileEntryInput = z.object({
  key: z.string().min(1).max(80),
  value: z.string().min(1).max(2000).nullable(),
});
export type SetProfileEntryInput = z.infer<typeof SetProfileEntryInput>;

export const MemoryContentInput = z.object({ content: z.string().trim().min(1).max(4000) });
export type MemoryContentInput = z.infer<typeof MemoryContentInput>;

/**
 * M5: edit one Long-term Memory. `shared: true` shares it with every other Bot of the User
 * (Long-term Memory stays private per Bot unless the User marks an entry shared).
 */
export const UpdateLongTermInput = z
  .object({ content: z.string().trim().min(1).max(4000).optional(), shared: z.boolean().optional() })
  .refine((v) => v.content !== undefined || v.shared !== undefined, { error: "Nothing to change" });
export type UpdateLongTermInput = z.infer<typeof UpdateLongTermInput>;

export const ResolveProposalInput = z.object({ approved: z.boolean() });

export const ActivityQuery = z.object({
  day: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  q: z.string().trim().min(1).max(100).optional(),
});
export type ActivityQuery = z.infer<typeof ActivityQuery>;

/** One day of the Activity Log (D10), or search hits across days when `q` is set. */
export const ActivityDayView = z.object({
  day: z.string(),
  entries: z.array(ActivityLogEntry),
  /** Days that have entries, newest first (the `Today` day picker). */
  days: z.array(z.string()),
});
export type ActivityDayView = z.infer<typeof ActivityDayView>;

/** Export of every Memory layer of one Bot. Secrets never enter Memory, so the file has none. */
export const MemoryExport = z.object({
  bot: z.string(),
  exportedAt: Timestamp,
  profile: z.array(ProfileEntry),
  longTermMemory: z.array(LongTermMemoryEntry),
  activityLog: z.array(ActivityLogEntry),
  changelog: z.array(MemoryChangelogEntry),
});
export type MemoryExport = z.infer<typeof MemoryExport>;

/** Download envelope: the client saves `content` as a file (web Blob, Desktop save dialog). */
export const MemoryExportFile = z.object({
  filename: z.string(),
  mimeType: z.enum(["application/json", "text/markdown"]),
  content: z.string(),
});
export type MemoryExportFile = z.infer<typeof MemoryExportFile>;

export function memoryExportFile(data: MemoryExport, format: MemoryExportFormat, slug: string): MemoryExportFile {
  const day = data.exportedAt.slice(0, 10);
  if (format === "json") {
    return {
      filename: `${slug}-memory-${day}.json`,
      mimeType: "application/json",
      content: JSON.stringify(data, null, 2),
    };
  }
  return { filename: `${slug}-memory-${day}.md`, mimeType: "text/markdown", content: memoryToMarkdown(data) };
}

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

/** Markdown export: easy to read, one section per layer. */
export function memoryToMarkdown(data: MemoryExport): string {
  const lines: string[] = [`# ${data.bot} memory`, "", `Exported ${data.exportedAt}`, "", "## Profile", ""];
  if (data.profile.length === 0) lines.push("Nothing yet.");
  for (const p of data.profile) lines.push(`- **${oneLine(p.key)}:** ${oneLine(p.value)}`);
  lines.push("", "## Long-term memory", "");
  if (data.longTermMemory.length === 0) lines.push("Nothing yet.");
  for (const m of data.longTermMemory) lines.push(`- ${oneLine(m.content)} (${m.source}, ${m.updatedAt.slice(0, 10)})`);
  lines.push("", "## Activity log", "");
  if (data.activityLog.length === 0) lines.push("Nothing yet.");
  let day = "";
  for (const a of data.activityLog) {
    if (a.day !== day) {
      day = a.day;
      lines.push("", `### ${day}`, "");
    }
    lines.push(`- ${a.createdAt.slice(11, 16)} ${oneLine(a.summary)}${a.detail ? ` (${oneLine(a.detail)})` : ""}`);
  }
  lines.push("", "## Changes", "");
  if (data.changelog.length === 0) lines.push("Nothing yet.");
  for (const c of data.changelog) {
    const what = c.op === "delete" ? (c.before ?? "") : (c.after ?? "");
    lines.push(
      `- ${c.createdAt.slice(0, 16).replace("T", " ")} ${c.op} ${c.layer}: ${oneLine(what)}${c.undoneAt ? " (undone)" : ""}`,
    );
  }
  return `${lines.join("\n")}\n`;
}

// ---------------------------------------------------------------------------------------------
// Dreaming plan (Background Model output, validated before anything changes)
// ---------------------------------------------------------------------------------------------

export const DreamOp = z.discriminatedUnion("op", [
  z.object({ op: z.literal("add"), content: z.string().min(1).max(4000), reason: z.string().max(500).default("") }),
  z.object({
    op: z.literal("update"),
    id: z.string().min(1),
    content: z.string().min(1).max(4000),
    reason: z.string().max(500).default(""),
  }),
  z.object({ op: z.literal("delete"), id: z.string().min(1), reason: z.string().max(500).default("") }),
  z.object({
    op: z.literal("propose-profile"),
    key: z.string().min(1).max(80),
    value: z.string().min(1).max(2000).nullable(),
    reason: z.string().max(500).default(""),
  }),
]);
export type DreamOp = z.infer<typeof DreamOp>;

export const DreamPlan = z.object({
  ops: z.array(DreamOp).max(50).default([]),
  /** One short sentence for the Desk Dreaming summary. */
  summary: z.string().max(300).default(""),
});
export type DreamPlan = z.infer<typeof DreamPlan>;

/** Parse the Model's Dreaming answer. Invalid ops are dropped; a broken answer is an empty plan. */
export function parseDreamPlan(text: string): DreamPlan {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return { ops: [], summary: "" };
  let raw: unknown;
  try {
    raw = JSON.parse(text.slice(start, end + 1));
  } catch {
    return { ops: [], summary: "" };
  }
  const obj = (raw && typeof raw === "object" ? raw : {}) as { ops?: unknown; summary?: unknown };
  const ops = (Array.isArray(obj.ops) ? obj.ops : [])
    .map((o) => DreamOp.safeParse(o))
    .filter((r) => r.success)
    .map((r) => r.data)
    .slice(0, 50);
  return { ops, summary: typeof obj.summary === "string" ? obj.summary.slice(0, 300) : "" };
}

/** Plain changelog label for the Dreaming diff card (`added` / `updated` / `removed`). */
export function changeKind(op: z.infer<typeof MemoryChangeOp>): "added" | "updated" | "removed" {
  return op === "add" ? "added" : op === "update" ? "updated" : "removed";
}
