import { z } from "zod";

export const MAX_CHAT_BYTES = 5 * 1024 * 1024;
export const MAX_CHAT_FILES = 4;
export const ChatFile = z.object({
  id: z.string().uuid(),
  name: z
    .string()
    .trim()
    .min(1)
    .max(180)
    .regex(/^[^\r\n/\\]+$/),
  mime: z.enum([
    "text/plain",
    "text/markdown",
    "text/csv",
    "application/json",
    "application/pdf",
    "image/png",
    "image/jpeg",
    "image/webp",
  ]),
  size: z.number().int().positive().max(MAX_CHAT_BYTES),
});
export type ChatFile = z.infer<typeof ChatFile>;
export const UploadChatFile = ChatFile.omit({ id: true }).extend({
  data: z
    .string()
    .min(1)
    .max(4 * Math.ceil(MAX_CHAT_BYTES / 3))
    .base64(),
});
export function chatFileKey(userId: string, botId: string, id: string) {
  return `attachments/${encodeURIComponent(userId)}/${encodeURIComponent(botId)}/${id}`;
}

// Persist references only. The Bot reads the bytes for the Model call.
const prefix = "[duckbot-files:v1]";
export function withChatFiles(text: string, files: readonly ChatFile[]) {
  return files.length ? [text, prefix + JSON.stringify(files)].filter(Boolean).join("\n\n") : text;
}
export function splitChatFiles(input: string): { text: string; files: ChatFile[] } {
  const i = input.lastIndexOf(prefix);
  if (i >= 0 && (i === 0 || input.slice(i - 2, i) === "\n\n")) {
    try {
      const files = z
        .array(ChatFile)
        .min(1)
        .max(MAX_CHAT_FILES)
        .parse(JSON.parse(input.slice(i + prefix.length)));
      return { text: input.slice(0, i).trimEnd(), files };
    } catch {
      /* Keep a malformed marker as plain text. */
    }
  }
  return { text: input, files: [] };
}
