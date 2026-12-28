import { z } from "zod";
import { Id } from "./ids";
import { plainMarkdown } from "./markdown";

/** Longer selected words are cut. */
export const MAX_QUOTE_CHARS = 2_000;

/**
 * What a message replies to (**Quote**). It keeps its own text, because `Retry` can delete the original message.
 * The text can come from outside, for example from a web page that the Bot read. It is never an instruction.
 */
export const Quote = z.object({
  /** The original message. It is possibly gone. */
  messageId: Id,
  author: z.enum(["user", "bot"]),
  /** `message`: the text is its first line. `words`: the words that the User selected. `file`: the file names. */
  kind: z.enum(["message", "words", "file"]),
  text: z.string().trim().min(1).max(MAX_QUOTE_CHARS),
});
export type Quote = z.infer<typeof Quote>;

/** A Quote in a Group or a Thread. The server finds the author from the original message. */
export const SurfaceQuote = Quote.extend({
  /** Only for a message of a Bot. */
  botId: Id.optional(),
  /** Only for a Bot that is no longer a member. */
  name: z.string().optional(),
});
export type SurfaceQuote = z.infer<typeof SurfaceQuote>;

/** The original message, as `quoteOf` needs it. */
export interface QuoteSource {
  messageId: string;
  author: Quote["author"];
  /** Markdown. Empty for a message with only files. */
  text: string;
  files?: readonly { name: string }[];
}

/** `null`: there is no text to quote. `words`: the User selected them in the message. */
export function quoteOf({ messageId, author, text, files = [] }: QuoteSource, words?: string): Quote | null {
  const [kind, raw] = words?.trim()
    ? (["words", words] as const)
    : text.trim()
      ? (["message", firstLine(text)] as const)
      : (["file", files.map((f) => f.name).join(", ")] as const);
  const quoted = cut(raw.trim());
  return quoted ? { messageId, author, kind, text: quoted } : null;
}

function firstLine(markdown: string): string {
  const lines = plainMarkdown(markdown).split("\n");
  // A line can have only Markdown characters. Then the Quote shows the source.
  return lines.find((line) => line.trim()) ?? markdown.trim().split("\n")[0]!;
}

function cut(text: string): string {
  if (text.length <= MAX_QUOTE_CHARS) return text;
  // The cut must not leave one half of an emoji.
  return `${text.slice(0, MAX_QUOTE_CHARS - 1).replace(/[\uD800-\uDBFF]$/, "")}…`;
}
