import { z } from "zod";
import { ChatFileState, MAX_CHAT_FILES, SentChatFile, splitChatFiles } from "./chat-files";
import { Id, Slug, Timestamp } from "./ids";
import { PictureViews } from "./pictures";
import { Quote, SurfaceQuote } from "./quote";
import { SurfaceReaction } from "./reaction";
import { TurnProblem } from "./work";

/** Phase 2 (M6). Every Group and Channel holds one User and multiple Bots (ADR 0006). */

export const ResponderMode = z.enum(["lead", "auto", "all", "mention"]);
export type ResponderMode = z.infer<typeof ResponderMode>;

export const DEFAULT_ROUND_LIMIT = 6;

export const Group = z.object({
  id: Id,
  name: z.string().min(1).max(80),
  botIds: z.array(Id).min(2),
  leadBotId: Id.nullable(),
  responderMode: ResponderMode.default("lead"),
  roundLimit: z.number().int().min(1).max(20).default(DEFAULT_ROUND_LIMIT),
  createdAt: Timestamp,
});
export type Group = z.infer<typeof Group>;

/**
 * Round Limit: consecutive Bot replies since the last User message. A Bot may reply only while
 * the count is below the limit; then the User must respond.
 */
export function canBotReplyInGroup(consecutiveBotReplies: number, roundLimit: number): boolean {
  return consecutiveBotReplies < roundLimit;
}

/** Which Bots reply to one User message, before the lead or the Background Model chooses. */
export function candidateResponders(
  group: Pick<Group, "botIds" | "leadBotId" | "responderMode">,
  mentionedBotIds: ReadonlyArray<string>,
): string[] {
  const mentioned = group.botIds.filter((id) => mentionedBotIds.includes(id));
  switch (group.responderMode) {
    case "mention":
      return mentioned;
    case "all":
      return [...group.botIds];
    case "lead":
      return mentioned.length > 0 ? mentioned : group.leadBotId ? [group.leadBotId] : [];
    case "auto":
      return mentioned.length > 0 ? mentioned : [...group.botIds];
  }
}

export const Channel = z.object({
  id: Id,
  /** Shown as `#<slug>`. */
  slug: Slug,
  name: z.string().min(1).max(80),
  memberBotIds: z.array(Id),
  createdAt: Timestamp,
});
export type Channel = z.infer<typeof Channel>;

/** Glossary **Thread**: an opening message and its replies inside a Channel. */
export const ChannelThread = z.object({
  id: Id,
  channelId: Id,
  openingMessageId: Id,
  labels: z.record(z.string(), z.string()).default({}),
  createdAt: Timestamp,
});
export type ChannelThread = z.infer<typeof ChannelThread>;

export const ChannelMessage = z.object({
  id: Id,
  channelId: Id,
  threadId: Id,
  author: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("user") }),
    z.object({ kind: z.literal("bot"), botId: Id }),
  ]),
  markdown: z.string().max(20_000),
  createdAt: Timestamp,
});
export type ChannelMessage = z.infer<typeof ChannelMessage>;

export const ReplySummary = z.object({
  replierIds: z.array(z.string()),
  replyCount: z.number().int().min(0),
  lastReplyAt: Timestamp.nullable(),
});
export type ReplySummary = z.infer<typeof ReplySummary>;

/** Compact line under an opening message: repliers (first-reply order), count, last reply time. */
export function computeReplySummary(
  replies: ReadonlyArray<Pick<ChannelMessage, "author" | "createdAt">>,
): ReplySummary {
  const sorted = [...replies].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const repliers: string[] = [];
  for (const r of sorted) {
    const key = r.author.kind === "user" ? "user" : r.author.botId;
    if (!repliers.includes(key)) repliers.push(key);
  }
  return {
    replierIds: repliers,
    replyCount: sorted.length,
    lastReplyAt: sorted.at(-1)?.createdAt ?? null,
  };
}

// ---------------------------------------------------------------------------------------------
// M6 API shapes: Groups (`/groups/<id>`) and Channels (`/channels/<id>`). Single-user (ADR 0006).
// ---------------------------------------------------------------------------------------------

/** A Bot as a Group or Channel member shows it (no ids of other Users ever exist). */
export const MemberBot = z.object({
  isCopy: z.boolean().optional(),
  id: Id,
  slug: Slug,
  name: z.string(),
  character: z.enum(["chief-of-staff", "code-bot", "research-bot"]),
  description: z.string().default(""),
});
export type MemberBot = z.infer<typeof MemberBot>;

export const GroupView = z.object({
  formerMembers: z.array(MemberBot).optional(),
  id: Id,
  name: z.string(),
  members: z.array(MemberBot),
  leadBotId: Id.nullable(),
  responderMode: ResponderMode,
  roundLimit: z.number().int().min(1).max(20),
  archived: z.boolean(),
  createdAt: Timestamp,
});
export type GroupView = z.infer<typeof GroupView>;

export const CreateGroupInput = z.object({
  name: z.string().trim().min(1).max(80),
  /** Bot slugs. At least two Bots: a Group is the User plus several Bots. */
  bots: z.array(Slug).min(2).max(12),
  /** Bot slug of the lead. Default: the Chief of Staff when it is a member, else the first Bot. */
  lead: Slug.optional(),
  responderMode: ResponderMode.optional(),
  roundLimit: z.number().int().min(1).max(20).optional(),
});
export type CreateGroupInput = z.infer<typeof CreateGroupInput>;

export const UpdateGroupInput = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    bots: z.array(Slug).min(2).max(12).optional(),
    lead: Slug.optional(),
    responderMode: ResponderMode.optional(),
    roundLimit: z.number().int().min(1).max(20).optional(),
    archived: z.boolean().optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), { error: "Nothing to change" });
export type UpdateGroupInput = z.infer<typeof UpdateGroupInput>;

/** Server-rendered card inside a Group or Channel message (never Model output). */
export const SurfaceCard = z.discriminatedUnion("type", [
  /** Approval from the `ApprovalStore` of Bot `bot` (slug). */
  z.object({ type: z.literal("approval"), approvalId: Id, bot: Slug }),
  /** `request_secret` card. The name, the host, and the status come from the server record. */
  z.object({ type: z.literal("secret-request"), requestId: Id }),
  /** Round Limit card (Group) or notice (Channel Thread). */
  z.object({ type: z.literal("round-limit") }),
  /** Static read-only report on R2 behind a revocable link. */
  z.object({ type: z.literal("report"), reportId: Id, title: z.string(), url: z.string() }),
  /** M7: a Task linked to this Thread. `bot` is the assigned Bot (slug). */
  z.object({ type: z.literal("task"), taskId: Id, title: z.string(), bot: Slug }),
]);
export type SurfaceCard = z.infer<typeof SurfaceCard>;

export const SurfaceAuthor = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("user") }),
  /** `name`: only for a Bot that is no longer a member (removed or deleted). */
  z.object({ kind: z.literal("bot"), botId: Id, name: z.string().optional() }),
  z.object({ kind: z.literal("system") }),
]);
export type SurfaceAuthor = z.infer<typeof SurfaceAuthor>;

/** The files of a sent message. They belong to the Group or the Channel, not to one Bot. */
const Attachments = z.array(SentChatFile).default([]);
/** What the last Bot could not read, by file id. */
const FileStates = z.record(z.string(), ChatFileState).optional();

/** Why a Bot could not finish, or why its Backup Model answered. An app shows only the reasons that it knows. */
export const SurfaceProblem = z.object({ botId: Id, reason: TurnProblem });
export type SurfaceProblem = z.infer<typeof SurfaceProblem>;

/** For the Message Actions. A value from a newer server must not break the list of messages. */
const ActionFields = {
  /** Match a User message to its outbox entry, also when the live event arrives first. */
  idempotencyKey: z.string().optional(),
  /** What this message of the User replies to. */
  quote: SurfaceQuote.optional().catch(undefined),
  /** The oldest first. At most one for each author. */
  reactions: z.array(SurfaceReaction).optional().catch(undefined),
  /** The pictures that the Bot made for this reply. They belong to the Group or the Channel. */
  pictures: PictureViews,
  /** The Run whose steps `Show steps` opens. Only on its last bubble, and only when it has steps. */
  stepsOf: Id.optional(),
  /** In a system line: the Bot failed. In a message of the Bot: the Backup Model answered. */
  problem: SurfaceProblem.optional().catch(undefined),
};

const historyFields = {
  seq: z.number().int().optional(),
  hasOlder: z.boolean().optional(),
  hasNewer: z.boolean().optional(),
};

export const GroupMessage = z.object({
  ...historyFields,
  id: Id,
  groupId: Id,
  author: SurfaceAuthor,
  /** Markdown (Bot) or plain text (User). */
  text: z.string().max(20_000),
  attachments: Attachments,
  fileStates: FileStates,
  /** `intro`: Bot introduction (no actions). `notice`: plain system line (Run limit, paused). */
  kind: z.enum(["normal", "intro", "notice"]),
  cards: z.array(SurfaceCard).default([]),
  /** Suggestion Chips (up to three), on the last introduction only. */
  chips: z.array(z.string()).max(3).default([]),
  ...ActionFields,
  createdAt: Timestamp,
});
export type GroupMessage = z.infer<typeof GroupMessage>;

/** A Bot that works on a Group or Channel reply now (Worked Trace row with `actor`). */
export const SurfaceWork = z.object({
  botId: Id,
  runId: Id,
  status: z.enum(["working", "waiting"]),
  step: z.string().nullable(),
  startedAt: Timestamp,
});
export type SurfaceWork = z.infer<typeof SurfaceWork>;

export const GroupState = z.object({
  group: GroupView,
  messages: z.array(GroupMessage),
  /** Consecutive Bot replies since the last User message, and the current limit (Round Limit). */
  round: z.object({ count: z.number().int().min(0), limit: z.number().int().min(1) }),
  /** True while the Round Limit card waits for the User. */
  roundLimitReached: z.boolean(),
  working: z.array(SurfaceWork),
  /** Bots that reply after the working Bot, in order. */
  next: z.array(Id).optional(),
});
export type GroupState = z.infer<typeof GroupState>;

/**
 * The client makes one key for each message and sends it again with each retry. The server stores
 * it with the message, so a retry after a lost answer creates no second message.
 */
export const IdempotencyKey = z.string().regex(/^[A-Za-z0-9_-]{8,64}$/);

/** The Group stores its files in the text. A text that looks like a file list could skip the check of the files. */
const MessageText = z
  .string()
  .trim()
  .max(20_000)
  .refine((text) => splitChatFiles(text).files.length === 0, { error: "This text cannot be sent" });
const NewAttachments = z.array(SentChatFile).max(MAX_CHAT_FILES).optional();
/** The message goes out also with a Quote that is not correct. */
const NewQuote = Quote.optional().catch(undefined);
const EMPTY = { error: "Write a message or attach a file" };

export const PostGroupMessageInput = z
  .object({
    text: MessageText,
    attachments: NewAttachments,
    quote: NewQuote,
    idempotencyKey: IdempotencyKey.optional(),
  })
  .refine((v) => v.text || v.attachments?.length, EMPTY);
export const ContinueRoundsInput = z.object({ rounds: z.number().int().min(1).max(10).default(3) });

// ---------------------------------------------------------------------------------------------
// Channels
// ---------------------------------------------------------------------------------------------

/** `Request summary` in a Thread: a User reply with this text. It gives one summary from one Bot. */
export const THREAD_SUMMARY_REQUEST = "Summarize this thread in a few lines.";

/** Internal Channel Triggers that wake subscribed Bots (harness.md §4). */
export const ChannelTriggerKind = z.enum(["new-thread", "label-change", "task-ready"]);
export type ChannelTriggerKind = z.infer<typeof ChannelTriggerKind>;

export const ChannelMember = MemberBot.extend({ subscriptions: z.array(ChannelTriggerKind) });
export type ChannelMember = z.infer<typeof ChannelMember>;

export const ChannelView = z.object({
  formerMembers: z.array(MemberBot).optional(),
  id: Id,
  slug: Slug,
  name: z.string(),
  description: z.string(),
  members: z.array(ChannelMember),
  archived: z.boolean(),
  createdAt: Timestamp,
});
export type ChannelView = z.infer<typeof ChannelView>;

export const CreateChannelInput = z.object({
  /** Shown as `#<slug>`; the slug is built from it. */
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(300).optional(),
  bots: z.array(Slug).min(1).max(12),
});
export type CreateChannelInput = z.infer<typeof CreateChannelInput>;

export const UpdateChannelInput = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    description: z.string().trim().max(300).optional(),
    bots: z.array(Slug).min(1).max(12).optional(),
    archived: z.boolean().optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), { error: "Nothing to change" });
export type UpdateChannelInput = z.infer<typeof UpdateChannelInput>;

export const SetSubscriptionsInput = z.object({ subscriptions: z.array(ChannelTriggerKind) });

/** `key=value` labels on a Thread. Keys are short kebab-case words. */
export const ThreadLabels = z.record(z.string().regex(/^[a-z0-9][a-z0-9-]{0,31}$/), z.string().min(1).max(64));
export type ThreadLabels = z.infer<typeof ThreadLabels>;

/** Parse `key=value` tokens (`status=open owner=research-bot`). Invalid tokens are dropped. */
export function parseLabels(text: string): ThreadLabels {
  const out: Record<string, string> = {};
  for (const token of text.split(/\s+/)) {
    const m = /^([a-z0-9][a-z0-9-]{0,31})=(.{1,64})$/.exec(token.trim());
    if (m) out[m[1]!] = m[2]!;
  }
  return out;
}

export const ChannelPost = z.object({
  ...historyFields,
  id: Id,
  channelId: Id,
  threadId: Id,
  author: SurfaceAuthor,
  markdown: z.string().max(20_000),
  attachments: Attachments,
  fileStates: FileStates,
  cards: z.array(SurfaceCard).default([]),
  ...ActionFields,
  createdAt: Timestamp,
});
export type ChannelPost = z.infer<typeof ChannelPost>;

/** One Thread in the Channel view: only the opening message and its Reply Summary. */
export const ThreadSummary = z.object({
  ...historyFields,
  id: Id,
  labels: ThreadLabels,
  opening: ChannelPost,
  replies: ReplySummary,
  /** The system lines with a `problem` since the last message of the User. The Reply Summary does not count them. */
  failures: z.array(ChannelPost).optional().catch(undefined),
  createdAt: Timestamp,
});
export type ThreadSummary = z.infer<typeof ThreadSummary>;

export const ChannelState = z.object({
  channel: ChannelView,
  threads: z.array(ThreadSummary),
  working: z.array(SurfaceWork.extend({ threadId: Id })),
});
export type ChannelState = z.infer<typeof ChannelState>;

export const ThreadDetail = z.object({
  thread: ThreadSummary,
  replies: z.array(ChannelPost),
  roundLimitReached: z.boolean(),
  working: z.array(SurfaceWork),
});
export type ThreadDetail = z.infer<typeof ThreadDetail>;

export const PostThreadInput = z
  .object({
    markdown: MessageText,
    labels: ThreadLabels.optional(),
    attachments: NewAttachments,
    idempotencyKey: IdempotencyKey.optional(),
  })
  .refine((v) => v.markdown || v.attachments?.length, EMPTY);
export type PostThreadInput = z.infer<typeof PostThreadInput>;

export const PostReplyInput = z
  .object({
    markdown: MessageText,
    attachments: NewAttachments,
    quote: NewQuote,
    idempotencyKey: IdempotencyKey.optional(),
  })
  .refine((v) => v.markdown || v.attachments?.length, EMPTY);
export type PostReplyInput = z.infer<typeof PostReplyInput>;

export const SetLabelsInput = z.object({ labels: ThreadLabels });

/** Round Limit for a Channel Thread: consecutive Bot replies since the last User reply. */
export const CHANNEL_ROUND_LIMIT = DEFAULT_ROUND_LIMIT;

/** Static read-only report on R2 behind a revocable link (single-user: no accounts, no sharing UI). */
export const Report = z.object({
  id: Id,
  botId: Id,
  title: z.string().max(200),
  /** Relative path of the public read-only page (`/api/r/<token>`); null once revoked. */
  url: z.string().nullable(),
  createdAt: Timestamp,
  revokedAt: Timestamp.nullable(),
});
export type Report = z.infer<typeof Report>;

export const PUBLISH_REPORT_TOOL = "publish_report";
/** The result of `publish_report`. Results from before #121 have no title. */
const PublishedReport = z.object({ reportId: Id, title: z.string().default("Report"), url: z.string() });
export type PublishedReport = z.infer<typeof PublishedReport>;

/** The Report in the saved result of `publish_report`. Null: the tool failed, or the result has another shape. */
export function publishedReport(result: string): PublishedReport | null {
  try {
    return PublishedReport.safeParse(JSON.parse(result)).data ?? null;
  } catch {
    return null;
  }
}

/** Durable Object name of a Group or Channel. Built only from session-resolved ids (AGENTS.md §3). */
export function groupObjectName(userId: string, groupId: string): string {
  return `${userId}:${groupId}`;
}
export const channelObjectName = groupObjectName;
