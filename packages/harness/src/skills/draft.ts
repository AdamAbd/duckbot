import {
  chat,
  EventType,
  fromSpecTokenUsage,
  type AnyTextAdapter,
  type StreamChunk,
  type TokenUsage,
} from "@tanstack/ai";
import { z } from "zod";
import { redactLikelySecrets } from "../memory/memory-store";
import type { SecretLedger } from "../permissions/redaction";
import { SKILL_LIMITS, toBase64 } from "./github";
import { reviewUpload } from "./upload";

const SYSTEM = `Write a private Skill for the User to review. Return only JSON of the form
{"files":[{"path":"SKILL.md","content":"..."}]}. Use YAML frontmatter with a short lowercase
hyphenated name and a description. Put the instructions after the frontmatter.
Use relative paths. Include only necessary text files. Never include credentials or Secret values.
Never install or run anything.`;

const Draft = z.strictObject({
  files: z.array(z.strictObject({ path: z.string().max(512), content: z.string() })).max(SKILL_LIMITS.maxFiles),
});

function safe(text: string, ledger: SecretLedger) {
  return (
    ledger.redact(text) === text &&
    redactLikelySecrets(text) === text &&
    !/(?:-----BEGIN [^\n]*PRIVATE KEY-----|\bbearer\s+\S+|\b(?:password|api[_-]?key|token|secret)\s*[:=]\s*\S+)/i.test(
      text,
    )
  );
}

/** A fresh conversation with no tools, Memory or previous messages. Discard unsafe drafts in full. */
export async function draftSkill(
  adapter: AnyTextAdapter,
  task: string,
  ledger: SecretLedger,
  onUsage: (usage: TokenUsage) => void,
) {
  if (!safe(task, ledger)) return null;
  const abortController = new AbortController();
  const stream = chat({
    adapter,
    threadId: `skill_${crypto.randomUUID()}`,
    debug: false,
    abortController,
    systemPrompts: [SYSTEM],
    messages: [{ role: "user", content: task }],
  }) as AsyncIterable<StreamChunk>;
  let text = "";
  for await (const chunk of stream) {
    if (chunk.type === EventType.RUN_ERROR) return null;
    if (chunk.type === EventType.TEXT_MESSAGE_CONTENT) {
      text += chunk.delta;
      if (text.length > 2 * SKILL_LIMITS.maxTotalBytes) {
        abortController.abort();
        return null;
      }
    }
    if (chunk.type === EventType.RUN_FINISHED && chunk.usage) {
      const usage = Array.isArray(chunk.usage) ? fromSpecTokenUsage(chunk.usage) : chunk.usage;
      if (usage) onUsage(usage);
    }
  }
  const draft = Draft.parse(JSON.parse(text));
  if (!draft.files.every(({ path, content }) => safe(path, ledger) && safe(content, ledger))) return null;
  return reviewUpload({
    source: "upload",
    files: draft.files.map(({ path, content }) => ({ path, data: toBase64(new TextEncoder().encode(content)) })),
  });
}
