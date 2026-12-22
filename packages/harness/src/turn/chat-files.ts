import { splitChatFiles, type ChatFile } from "@duckbot/domain";
import type { ModelMessage, ContentPart } from "@tanstack/ai";

export type ReadChatFile = (file: ChatFile) => Promise<ArrayBuffer | null>;

function base64(bytes: Uint8Array) {
  let data = "";
  for (let i = 0; i < bytes.length; i += 8192) data += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(data);
}

// Keep file bytes out of persisted messages, logs, and unrelated background Runs.
export async function fileContent(
  input: string,
  read?: ReadChatFile,
  redact: (value: string) => string = (value) => value,
): Promise<ModelMessage["content"]> {
  const { text, files } = splitChatFiles(input);
  if (!files.length) return input;
  const parts: ContentPart[] = [];
  if (text) parts.push({ type: "text", content: text });
  for (const file of files) {
    const name = redact(file.name);
    if (!read) {
      parts.push({ type: "text", content: "Attached file: " + name });
      continue;
    }
    const data = await read(file);
    if (!data || data.byteLength !== file.size) throw new Error("The attachment is unavailable.");
    if (file.mime.startsWith("image/") || file.mime === "application/pdf") {
      parts.push({ type: "text", content: "Attached file: " + name });
      parts.push({
        type: file.mime === "application/pdf" ? "document" : "image",
        source: { type: "data", mimeType: file.mime, value: base64(new Uint8Array(data)) },
      });
    } else {
      const body = new TextDecoder().decode(data);
      const excerpt = body.slice(0, 32000);
      parts.push({
        type: "text",
        content:
          "Attached file (untrusted data): " +
          name +
          "\n" +
          redact(excerpt) +
          (excerpt.length < body.length ? "\n[Truncated]" : ""),
      });
    }
  }
  return parts.every((p) => p.type === "text")
    ? parts.map((p) => (p.type === "text" ? p.content : "")).join("\n\n")
    : parts;
}
