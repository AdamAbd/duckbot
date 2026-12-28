import { z } from "zod";

export const MAX_CHAT_BYTES = 5 * 1024 * 1024;
export const MAX_CHAT_FILES = 4;
/** One Model input for a Group or a Channel has the files of all messages that the Bot did not answer yet. */
export const MAX_PROMPT_FILES = 20;
/** The Bot reads this many bytes of files for one message: as much as a full message has. */
export const MAX_READ_BYTES = MAX_CHAT_FILES * MAX_CHAT_BYTES;
/** The Bot reads this many characters of a text file. */
export const MAX_CHAT_FILE_CHARS = 32_000;
/** Pixels. Absent: not a picture, or a file from before the server measured pictures. */
const Side = z.number().int().positive().max(65_535).optional().catch(undefined);
export const ChatFile = z.object({
  id: z.uuid(),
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
  /** The size of a picture as it shows, from the server (`pictureInfo`). A Surface keeps this space free. */
  width: Side,
  height: Side,
});
export type ChatFile = z.infer<typeof ChatFile>;
/** `missing`: the Bot cannot read the file (not in storage, changed, or a storage error). `partial`: the text is longer than `MAX_CHAT_FILE_CHARS`. */
export const ChatFileState = z.enum(["missing", "partial"]);
export type ChatFileState = z.infer<typeof ChatFileState>;
export const UploadChatFile = ChatFile.omit({ id: true, width: true, height: true }).extend({
  /** The Surface selects the id. A second upload with the same id stores no second file. */
  id: ChatFile.shape.id.optional(),
  data: z
    .base64()
    .min(1)
    .max(4 * Math.ceil(MAX_CHAT_BYTES / 3)),
});
/** `ownerId`: the id of the Bot, the Group, or the Channel of the conversation. */
export function chatFileKey(userId: string, ownerId: string, id: string) {
  return `attachments/${encodeURIComponent(userId)}/${encodeURIComponent(ownerId)}/${id}`;
}

/**
 * A file of a sent message. `at`: where the text has its name (**File Name**), as offsets in the text. The text
 * has the plain name, so an app that does not know `at` still shows a readable message.
 */
export const SentChatFile = ChatFile.extend({
  at: z.array(z.number().int().nonnegative()).optional().catch(undefined),
});
export type SentChatFile = ChatFile & { at?: number[] | undefined };

/** The files with only the positions where the text has their name. */
export function checkFileNames(text: string, files: readonly SentChatFile[]): SentChatFile[] {
  return files.map(({ at = [], ...file }) => {
    // The text can be different now, for example after a Secret value was removed.
    const found = at.filter((from) => text.startsWith(file.name, from));
    return found.length ? { ...file, at: found } : file;
  });
}

// Persist references only. The Bot reads the bytes for the Model call.
const prefix = "[duckbot-files:v1]";
export function withChatFiles(text: string, files: readonly SentChatFile[]) {
  return files.length ? [text, prefix + JSON.stringify(files)].filter(Boolean).join("\n\n") : text;
}
export function splitChatFiles(input: string): { text: string; files: SentChatFile[] } {
  const i = input.lastIndexOf(prefix);
  if (i >= 0 && (i === 0 || input.slice(i - 2, i) === "\n\n")) {
    try {
      const stored = z
        .array(SentChatFile)
        .min(1)
        .max(MAX_PROMPT_FILES)
        .parse(JSON.parse(input.slice(i + prefix.length)));
      const text = input.slice(0, i).trimEnd();
      return { text, files: checkFileNames(text, stored) };
    } catch {
      /* Keep a malformed marker as plain text. */
    }
  }
  return { text: input, files: [] };
}

/** The text in parts: each File Name is its file. */
export function fileNameParts(text: string, files: readonly SentChatFile[]): (string | SentChatFile)[] {
  const names = files.flatMap((file) => (file.at ?? []).map((from) => ({ from, file })));
  names.sort((a, b) => a.from - b.from);
  const parts: (string | SentChatFile)[] = [];
  let end = 0;
  for (const { from, file } of names) {
    if (from < end) continue;
    if (from > end) parts.push(text.slice(end, from));
    parts.push(file);
    end = from + file.name.length;
  }
  if (end < text.length) parts.push(text.slice(end));
  return parts;
}

/** The text without File Names: a file with the name `@code-bot.txt` mentions no Bot. */
export function withoutFileNames(text: string, files: readonly SentChatFile[]): string {
  return fileNameParts(text, files)
    .map((part) => (typeof part === "string" ? part : " "))
    .join("");
}

/** The parts without the names of files that are not in `files`. */
export function keepFileNames<Name extends { id: string }>(
  parts: readonly (string | Name)[],
  files: readonly { id: string }[],
): (string | Name)[] {
  const kept: (string | Name)[] = [];
  let removed = false;
  for (const part of parts) {
    if (typeof part !== "string") {
      removed = !files.some((f) => f.id === part.id);
      if (!removed) kept.push(part);
      continue;
    }
    // One space stays where the name was between two spaces.
    const before = kept.at(-1) ?? " ";
    const next = removed && typeof before === "string" && /\s$/.test(before) ? part.replace(/^ /, "") : part;
    if (next) kept.push(next);
    removed = false;
  }
  return kept;
}

/** The message to save. A part with an `id` is a File Name. The name of a file that is not in `files` goes away. */
export function withFileNames(parts: readonly (string | { id: string })[], files: readonly ChatFile[]): string {
  const at = new Map<string, number[]>();
  let text = "";
  for (const part of keepFileNames(parts, files)) {
    if (typeof part === "string") {
      text += text ? part : part.trimStart();
      continue;
    }
    at.set(part.id, [...(at.get(part.id) ?? []), text.length]);
    text += files.find((f) => f.id === part.id)!.name;
  }
  return withChatFiles(
    text.trimEnd(),
    files.map(({ id, name, mime, size, width, height }) => ({
      id,
      name,
      mime,
      size,
      ...(width && height ? { width, height } : {}),
      ...(at.has(id) ? { at: at.get(id)! } : {}),
    })),
  );
}
