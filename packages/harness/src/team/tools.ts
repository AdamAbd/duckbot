import { PUBLISH_REPORT_TOOL, ThreadLabels, type PublishedReport } from "@duckbot/domain";
import { z } from "zod";
import type { HarnessTool } from "../tools/types";

/**
 * Inter-Bot tools (harness.md §1, Phase 2): `delegate_task`, `message_bot` (M5),
 * `post_to_channel` and `publish_report` (M6). The receiving Bot always follows its own Policy
 * and its own daily Run budget, so delegation itself is a `read` action. Publishing a report
 * behind a link sends content out of Duck Bot, so it is `send` (asks under the default Policy).
 */

export interface TeamPort {
  /** Hand work to another Bot. Returns the plain tool result (started, or why it was refused). */
  delegate(input: {
    kind: "task" | "message";
    bot: string;
    text: string;
    runId: string;
    threadId: string;
  }): Promise<{ status: "started" | "refused"; message: string; delegationId?: string }>;
  /** The name of a Bot for the step label, so the User sees where the work goes. */
  nameOf?(ref: string): string;
  /** The Bots this Bot can reach (for the tool description and errors). */
  listBots(): Promise<Array<{ slug: string; name: string; description: string }>>;
  /** Post a new Thread (or a reply) in a Channel this Bot is a member of. */
  postToChannel(input: {
    channel: string;
    markdown: string;
    threadId?: string;
    labels?: Record<string, string>;
  }): Promise<{ threadId: string }>;
  /** Write a static read-only report to R2 and return its revocable link. */
  publishReport(input: { title: string; markdown: string; runId: string }): Promise<PublishedReport>;
}

const DelegateInput = z.object({
  bot: z.string().trim().min(1).max(80).describe("Slug or name of the Bot, for example research-bot"),
  task: z.string().trim().min(1).max(4000).describe("What the Bot should do, in plain words"),
});

const MessageInput = z.object({
  bot: z.string().trim().min(1).max(80).describe("Slug or name of the Bot"),
  message: z.string().trim().min(1).max(4000),
});

const PostInput = z.object({
  channel: z.string().trim().min(1).max(64).describe("Channel slug without #, for example pricing-desk"),
  markdown: z.string().trim().min(1).max(20_000),
  threadId: z.string().max(128).optional().describe("Reply in this Thread; leave empty to start a new Thread"),
  labels: ThreadLabels.optional(),
});

const ReportInput = z.object({
  title: z.string().trim().min(1).max(200),
  markdown: z.string().trim().min(1).max(100_000),
});

export function teamTools(port: TeamPort): HarnessTool[] {
  const nameOf = (ref: string) => port.nameOf?.(ref) ?? ref;
  const tools: Array<HarnessTool<any>> = [
    {
      name: "delegate_task",
      description:
        "Hand a task to another Bot of the User that is better at it. The other Bot works under its own Policy and budget, and its result is posted in this thread. Handoffs can pass between at most three Bots.",
      source: "builtin",
      inputSchema: DelegateInput,
      actionClass: "read",
      label: (i: z.infer<typeof DelegateInput>) => `Handing the task to ${nameOf(i.bot)}`,
      execute: async (input: z.infer<typeof DelegateInput>, ctx) =>
        port.delegate({ kind: "task", bot: input.bot, text: input.task, runId: ctx.runId, threadId: ctx.threadId }),
    },
    {
      name: "message_bot",
      description:
        "Ask another Bot of the User a short question. Its answer is posted in this thread. Use delegate_task for work.",
      source: "builtin",
      inputSchema: MessageInput,
      actionClass: "read",
      label: (i: z.infer<typeof MessageInput>) => `Asking ${nameOf(i.bot)}`,
      execute: async (input: z.infer<typeof MessageInput>, ctx) =>
        port.delegate({
          kind: "message",
          bot: input.bot,
          text: input.message,
          runId: ctx.runId,
          threadId: ctx.threadId,
        }),
    },
    {
      name: "list_bots",
      description: "List the other Bots of the User (slug, name, what they do).",
      source: "builtin",
      inputSchema: z.object({}),
      actionClass: "read",
      label: () => "Checking the team",
      execute: async () => port.listBots(),
    },
    {
      name: "post_to_channel",
      description:
        "Post Markdown in a Channel this Bot belongs to: a new Thread, or a reply when threadId is set. Labels are key=value pairs.",
      source: "builtin",
      inputSchema: PostInput,
      actionClass: "read",
      label: (i: z.infer<typeof PostInput>) => `Posting in #${i.channel}`,
      execute: async (input: z.infer<typeof PostInput>) =>
        port.postToChannel({
          channel: input.channel,
          markdown: input.markdown,
          ...(input.threadId ? { threadId: input.threadId } : {}),
          ...(input.labels ? { labels: input.labels } : {}),
        }),
    },
    {
      name: PUBLISH_REPORT_TOOL,
      description:
        "Publish a static read-only report (Markdown) behind a link the User can revoke. Anyone with the link can read it.",
      source: "builtin",
      inputSchema: ReportInput,
      actionClass: "send",
      label: () => "Publishing a report",
      summary: (i: z.infer<typeof ReportInput>) => `Publish the report "${i.title.slice(0, 120)}" behind a link`,
      execute: async (input: z.infer<typeof ReportInput>, ctx) =>
        port.publishReport({ title: input.title, markdown: input.markdown, runId: ctx.runId }),
    },
  ];
  return tools;
}
