import {
  BotSettings,
  isNothingToReport,
  NEW_BOT_POLICY,
  splitChatFiles,
  type BotRole,
  type MessagePart,
} from "@duckbot/domain";
import { redactLikelySecrets } from "../memory/memory-store";

export const DEFAULT_SETTINGS_INPUT = { policy: NEW_BOT_POLICY, heartbeat: {}, runLimit: {} };

/** Default settings for a newly configured Bot. Heartbeat is enabled only for Chief of Staff. */
export function defaultBotSettings(role?: BotRole): BotSettings {
  return BotSettings.parse({
    ...DEFAULT_SETTINGS_INPUT,
    heartbeat: { enabled: role === "chief-of-staff" },
  });
}

export function extractTextParts(parts: ReadonlyArray<MessagePart>): string {
  return parts
    .filter((p): p is Extract<MessagePart, { type: "text" }> => p.type === "text")
    .map((p) => p.content)
    .join("\n\n");
}

/**
 * Turn an assistant reply into a single-line sidebar preview (~120 chars): skips empty or
 * `NOTHING_TO_REPORT` text, strips markdown and GenUI fences, redacts secrets, and collapses space.
 */
export function formatReplyPreview(raw: string, redact?: (text: string) => string): string | null {
  if (!raw || isNothingToReport(raw)) return null;
  let text = raw
    .replace(/```openui[\s\S]*?(?:```|$)/gi, " ")
    .replace(/```[^\n]*\n?([\s\S]*?)```/g, "$1")
    .replace(/```/g, " ")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^\s*#{1,6}\s+/gm, "")
    .replace(/^\s*>\s?/gm, "")
    .replace(/^\s*(?:[-*+]\s+|\d+\.\s+)/gm, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/~~([^~]+)~~/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/[*`]/g, "");
  if (redact) text = redact(text);
  text = text.replace(/\s+/g, " ").trim();
  if (!text || isNothingToReport(text)) return null;
  if (text.length > 120) return `${text.slice(0, 119).trimEnd()}…`;
  return text;
}

/** Sidebar line of a chat message: its text, else its card or its files. Null: nothing to show. */
export function partsLine(
  role: "user" | "assistant",
  parts: ReadonlyArray<MessagePart>,
  redact: (text: string) => string,
): string | null {
  const clean = (text: string) => formatReplyPreview(text, (t) => redactLikelySecrets(redact(t)));
  if (role === "user") {
    const { text, files } = splitChatFiles(extractTextParts(parts));
    const line = clean(text) ?? clean(files.map((f) => f.name).join(", "));
    return line && `You: ${line}`;
  }
  const line = clean(extractTextParts(parts));
  if (line) return line;
  if (parts.some((p) => p.type === "approval")) return "Asked for your Approval";
  return parts.some((p) => p.type === "secret-request") ? "Asked for a Secret" : null;
}
