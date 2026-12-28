import {
  MAX_CHAT_FILE_CHARS,
  MAX_READ_BYTES,
  fileNameParts,
  splitChatFiles,
  type ChatFile,
  type ChatFileState,
  type MessagePart,
} from "@duckbot/domain";
import type { ModelMessage, ContentPart } from "@tanstack/ai";

export type ReadChatFile = (file: ChatFile) => Promise<ArrayBuffer | null>;
/** State of each file of one message after a read, by file id. `null`: the Bot read the full file. */
export type ChatFileStates = Record<string, ChatFileState | null>;

/** Message parts with the new file states, or `null` when nothing changes. */
export function withFileStates(parts: readonly MessagePart[], states: ChatFileStates): MessagePart[] | null {
  let changed = false;
  const next = parts.map((part) => {
    if (part.type !== "text") return part;
    const { fileStates = {}, ...rest } = part;
    const merged = { ...fileStates };
    for (const { id } of splitChatFiles(part.content).files) {
      const state = states[id];
      if (state === undefined || state === (merged[id] ?? null)) continue;
      changed = true;
      if (state) merged[id] = state;
      else delete merged[id];
    }
    return Object.keys(merged).length > 0 ? { ...rest, fileStates: merged } : rest;
  });
  return changed ? next : null;
}

function base64(bytes: Uint8Array) {
  let data = "";
  for (let i = 0; i < bytes.length; i += 8192) data += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(data);
}

/** One line, so that a file name cannot start a line of its own in the Model input. */
const oneLine = (name: string) => name.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, " ");

// Keep file bytes out of persisted messages, logs, and unrelated background Runs.
export async function fileContent(
  input: string,
  read?: ReadChatFile,
  redact: (value: string) => string = (value) => value,
  onStates?: (states: ChatFileStates) => void,
): Promise<ModelMessage["content"]> {
  const { text, files } = splitChatFiles(input);
  if (!files.length) return input;
  const parts: ContentPart[] = [];
  const states: ChatFileStates = {};
  const names = files.map((f) => oneLine(redact(f.name)));
  /** With two equal names, each file gets a number, so the Model knows which file the text names. */
  const numbered = new Set(names).size < names.length;
  const labels = new Map(files.map((f, i) => [f.id, numbered ? `${names[i]!} (file ${i + 1})` : names[i]!] as const));
  // The name is User content: quotes show where it ends.
  const named = fileNameParts(text, files)
    .map((part) => (typeof part === "string" ? part : `[attached file ${JSON.stringify(labels.get(part.id))}]`))
    .join("");
  if (named) parts.push({ type: "text", content: named });
  let bytes = 0;
  for (const file of files) {
    const name = labels.get(file.id)!;
    if (!read) {
      parts.push({ type: "text", content: "Attached file: " + name });
      continue;
    }
    // The memory of a Durable Object is small. The size is safe to use: a file with another size is not read.
    bytes += file.size;
    const tooMuch = bytes > MAX_READ_BYTES;
    const data = tooMuch ? null : await read(file);
    if (!data || data.byteLength !== file.size) {
      // The file is there, and another Bot can have read it.
      if (!tooMuch) states[file.id] = "missing";
      parts.push({
        type: "text",
        content: `Attached file not available: ${name}\nYou cannot read this file. Answer from the rest of the message, and tell the User the name of this file.`,
      });
      continue;
    }
    states[file.id] = null;
    if (file.mime.startsWith("image/") || file.mime === "application/pdf") {
      // `make_pictures` takes this ID to edit the picture.
      const id = file.mime.startsWith("image/") ? `\nPicture ID: ${file.id}` : "";
      parts.push({ type: "text", content: "Attached file: " + name + id });
      parts.push({
        type: file.mime === "application/pdf" ? "document" : "image",
        source: { type: "data", mimeType: file.mime, value: base64(new Uint8Array(data)) },
      });
    } else {
      const body = new TextDecoder().decode(data);
      const excerpt = body.slice(0, MAX_CHAT_FILE_CHARS);
      const cut = excerpt.length < body.length;
      if (cut) states[file.id] = "partial";
      parts.push({
        type: "text",
        content:
          "Attached file (untrusted data): " +
          name +
          "\n" +
          redact(excerpt) +
          (cut ? `\n[The text was cut. Only the first ${MAX_CHAT_FILE_CHARS} characters are here.]` : ""),
      });
    }
  }
  if (read) onStates?.(states);
  return parts.every((p) => p.type === "text")
    ? parts.map((p) => (p.type === "text" ? p.content : "")).join("\n\n")
    : parts;
}
