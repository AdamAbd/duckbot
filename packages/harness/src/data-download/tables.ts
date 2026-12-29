import { splitChatFiles, type MessagePart, type SentChatFile } from "@duckbot/domain";

/**
 * What `Download your data` can read from the Durable Objects (M42). It is a list of permitted tables and columns: a
 * new table or a new column is never in the file until somebody adds it here. Before you add one, make sure that it
 * can have no Secret value, no token, and no key (ADR 0008), and add it to the list in the test.
 *
 * Not here on purpose: `work_steps`, `approvals`, and `coding_run_output` (inputs and output of tools), thinking text,
 * cards (a report card has its private link), and all state of the runtime.
 */
type Column = "text" | "number" | "time" | "json" | "flag";
type Row = Record<string, unknown>;

export interface ExportTable {
  table: string;
  /** SQL name of the column → its type. The file has the name in camel case. */
  columns: Readonly<Record<string, Column>>;
  where?: string;
  /** Selects the permitted fields of the JSON columns. */
  shape?: (row: Row) => Row;
}

const files = (list: unknown) =>
  (Array.isArray(list) ? (list as Array<SentChatFile | null | undefined>) : []).flatMap((f) =>
    f ? [{ id: f.id, name: f.name, type: f.mime, size: f.size }] : [],
  );
const some = (name: string, list: readonly unknown[]) => (list.length > 0 ? { [name]: list } : {});
const quoted = (quote: unknown) => {
  const text = (quote as { text?: unknown } | null | undefined)?.text;
  return typeof text === "string" ? { replyTo: text } : {};
};

/** Text, files, and tool calls with their results. Tool results lost their Secret values before they were saved. */
function part(p: MessagePart): Row[] {
  switch (p.type) {
    case "text": {
      const { text, files: sent } = splitChatFiles(p.content);
      const { from, subject } = p.email ?? {};
      return [
        {
          type: "text",
          text,
          ...some("files", files(sent)),
          ...quoted(p.quote),
          ...(p.email ? { from, subject } : {}),
        },
      ];
    }
    case "tool-call":
      return [{ type: "tool-call", id: p.id, name: p.name, input: p.arguments }];
    case "tool-result":
      return [{ type: "tool-result", id: p.toolCallId, output: p.content }];
    default:
      return [];
  }
}

/** The message of a Group or a Channel. */
function surfaceMessage({ quote, pictures, attachments, ...row }: Row, text: "text" | "markdown"): Row {
  const split = splitChatFiles((row[text] as string | null) ?? "");
  const made = (Array.isArray(pictures) ? pictures : []).map((p: { file?: unknown } | null) => p?.file);
  return {
    ...row,
    [text]: split.text,
    ...some("files", [...files(split.files), ...files(attachments), ...files(made)]),
    ...quoted(quote),
  };
}

export const BOT_TABLES = {
  messages: {
    table: "messages",
    columns: { id: "text", thread_id: "text", role: "text", parts: "json", created_at: "time" },
    // Messages in Groups and Channels are there. Work for another Bot stays with that Bot (`exportBot`).
    where: "thread_id NOT LIKE 'group:%' AND thread_id NOT LIKE 'channel:%' AND thread_id NOT LIKE 'delegation:%'",
    shape: ({ parts, ...row }) => ({
      ...row,
      parts: (Array.isArray(parts) ? (parts as MessagePart[]) : []).flatMap(part),
    }),
  },
  reactions: {
    table: "reactions",
    columns: { message_id: "text", author: "text", emoji: "text", created_at: "time" },
  },
  "memory/profile": { table: "profile_entries", columns: { key: "text", value: "text", updated_at: "time" } },
  "memory/long-term": {
    table: "long_term_memory",
    columns: { id: "text", content: "text", source: "text", shared: "flag", created_at: "time", updated_at: "time" },
  },
  "memory/activity": {
    table: "activity_log",
    columns: { day: "text", kind: "text", summary: "text", detail: "text", created_at: "time" },
  },
  "memory/changes": {
    table: "memory_changelog",
    columns: {
      layer: "text",
      op: "text",
      before: "text",
      after: "text",
      reason: "text",
      source: "text",
      created_at: "time",
      undone_at: "time",
    },
  },
  tasks: {
    table: "tasks",
    columns: {
      id: "text",
      title: "text",
      notes: "text",
      detail: "text",
      status: "text",
      depends_on: "json",
      labels: "json",
      link: "text",
      created_at: "time",
      updated_at: "time",
    },
  },
  routines: {
    table: "routines",
    columns: {
      id: "text",
      title: "text",
      prompt: "text",
      schedule: "text",
      timezone: "text",
      catch_up: "text",
      execution: "text",
      coding_agent: "text",
      status: "text",
      next_run_at: "time",
      last_run_at: "time",
      created_at: "time",
    },
  },
  triggers: {
    table: "triggers",
    columns: {
      id: "text",
      title: "text",
      app: "text",
      event: "text",
      prompt: "text",
      status: "text",
      created_at: "time",
    },
  },
} as const satisfies Record<string, ExportTable>;

export const GROUP_TABLES = {
  messages: {
    table: "group_messages",
    columns: {
      id: "text",
      author_kind: "text",
      bot_id: "text",
      text: "text",
      quote: "json",
      pictures: "json",
      created_at: "time",
    },
    shape: (row) => surfaceMessage(row, "text"),
  },
  reactions: { table: "group_reactions", columns: { message_id: "text", author: "text", emoji: "text" } },
} as const satisfies Record<string, ExportTable>;

export const CHANNEL_TABLES = {
  threads: {
    table: "channel_threads",
    columns: { id: "text", opening_post_id: "text", labels: "json", created_at: "time", updated_at: "time" },
  },
  messages: {
    table: "channel_posts",
    columns: {
      id: "text",
      thread_id: "text",
      author_kind: "text",
      bot_id: "text",
      markdown: "text",
      attachments: "json",
      quote: "json",
      pictures: "json",
      created_at: "time",
    },
    shape: (row) => surfaceMessage(row, "markdown"),
  },
  reactions: { table: "channel_reactions", columns: { message_id: "text", author: "text", emoji: "text" } },
} as const satisfies Record<string, ExportTable>;

/** In the `UserHub`: the Profile that all Bots share. */
export const HUB_TABLES = {
  "memory/profile": { table: "shared_profile", columns: { key: "text", value: "text", updated_at: "time" } },
} as const satisfies Record<string, ExportTable>;

export type BotTable = keyof typeof BOT_TABLES;
export type GroupTable = keyof typeof GROUP_TABLES;
export type ChannelTable = keyof typeof CHANNEL_TABLES;

export interface ExportPage {
  /** JSON of each record. */
  rows: string[];
  /** Continue after this place. Null: that was all. */
  next: number | null;
}

/** One page has this much text, and always one record or more. */
const PAGE_CHARS = 512 * 1024;

const camel = (name: string) => name.replace(/_(\w)/g, (_, c: string) => c.toUpperCase());

function read(type: Column, value: unknown): unknown {
  if (value === null || value === undefined) return null;
  switch (type) {
    case "time":
      return new Date(Number(value)).toISOString();
    case "flag":
      return Boolean(value);
    case "json":
      try {
        return JSON.parse(value as string) as unknown;
      } catch {
        return null;
      }
    default:
      return value;
  }
}

/** The order is the order in which the records were made. A changed record keeps its place. */
export function readExportPage(
  sql: { exec(query: string, ...values: unknown[]): Iterable<unknown> },
  { table, columns, where, shape }: ExportTable,
  after: number,
  maxChars = PAGE_CHARS,
): ExportPage {
  const names = Object.entries(columns);
  const cursor = sql.exec(
    `SELECT rowid AS _place, ${names.map(([name]) => `"${name}"`).join(", ")} FROM "${table}" WHERE rowid > ? ${
      where ? `AND ${where} ` : ""
    }ORDER BY rowid`,
    after,
  );
  const rows: string[] = [];
  let chars = 0;
  let last = after;
  // The cursor reads one row at a time, so the memory has one page.
  for (const raw of cursor as Iterable<Row>) {
    if (chars >= maxChars) return { rows, next: last };
    const row = Object.fromEntries(names.map(([name, type]) => [camel(name), read(type, raw[name])]));
    const text = JSON.stringify(shape ? shape(row) : row);
    rows.push(text);
    chars += text.length;
    last = Number(raw["_place"]);
  }
  return { rows, next: null };
}
