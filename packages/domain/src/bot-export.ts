import { splitChatFiles } from "./chat-files";
import type { ChatMessage, MessagePart } from "./chat";
import { memoryToMarkdown, type MemoryExport, type MemoryExportFile } from "./memory";

/** The chats and the Memory of one Bot (`Download first`). */
export interface BotExport {
  memory: MemoryExport;
  /** Oldest first. */
  messages: ReadonlyArray<Pick<ChatMessage, "role" | "parts" | "createdAt">>;
}

/** A code block. The fence is longer than each fence in the text, so the text cannot end the block. */
function block(text: string): string {
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map((m) => m[0].length));
  const fence = "`".repeat(longest + 1);
  return `${fence}\n${text}\n${fence}`;
}

const quoted = (text: string) => text.replace(/^/gm, "> ");

/** Without thinking text and without cards: a card has only the ID of an Approval or of a Secret request. */
function partToMarkdown(part: MessagePart): string[] {
  switch (part.type) {
    case "text": {
      const { text, files } = splitChatFiles(part.content);
      return [
        ...(part.quote ? [quoted(part.quote.text)] : []),
        ...(text.trim() ? [text.trim()] : []),
        ...(files.length > 0 ? [`Files: ${files.map((f) => f.name).join(", ")}`] : []),
      ];
    }
    case "tool-call":
      return [`Tool: ${part.name}`, ...(part.arguments ? [block(part.arguments)] : [])];
    case "tool-result":
      return ["Result:", block(part.content)];
    default:
      return [];
  }
}

/** One Markdown file with the chats and each Memory layer. The caller removes the Secret values. */
export function botExportFile({ memory, messages }: BotExport, slug: string): MemoryExportFile {
  const lines = [`# Chats with ${memory.bot}`, "", `Exported ${memory.exportedAt}`, ""];
  let count = 0;
  for (const m of messages) {
    const text = m.parts.flatMap(partToMarkdown);
    if (text.length === 0) continue;
    count += 1;
    const author = m.role === "user" ? "You" : m.role === "assistant" ? memory.bot : "Duck Bot";
    lines.push(`## ${author}, ${m.createdAt.slice(0, 16).replace("T", " ")} UTC`, "", text.join("\n\n"), "");
  }
  if (count === 0) lines.push("Nothing yet.", "");
  return {
    filename: `${slug}-${memory.exportedAt.slice(0, 10)}.md`,
    mimeType: "text/markdown",
    content: `${lines.join("\n")}\n${memoryToMarkdown(memory)}`,
  };
}
