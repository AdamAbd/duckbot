import {
  BotSettings,
  CODING_AGENT_LABELS,
  isNothingToReport,
  NEW_BOT_POLICY,
  type BotRole,
  type CodingRun,
  type CodingRunStatus,
  type IncomingEmail,
  type MessagePart,
} from "@duckbot/domain";
import type { StoredSurface } from "../team/surface";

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

/** The line of an incoming email in the sidebar. */
export function emailSummary(email: IncomingEmail): string {
  return `Email from ${email.name ?? email.from}: ${email.subject || "(no subject)"}`;
}

/**
 * What an email Run knows: all email Runs with the same value share their messages. It is also the id of
 * the thread with the messages from before the cards. Null: this is not an email Run with a card.
 */
export function emailContext(surface: { stored: Partial<StoredSurface> } | null): string | null {
  const id = surface?.stored.meta?.contextThreadId;
  return typeof id === "string" ? id : null;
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

/** Current step of a Run that belongs to no turn. Its own title is the text of the User. */
export function codingWorkTitle(run: Pick<CodingRun, "agent" | "kind">): string {
  if (run.agent) return `Working with ${CODING_AGENT_LABELS[run.agent]}`;
  return run.kind === "terminal" ? "Running a command" : "Running a Skill";
}

const RUN_END: Partial<Record<CodingRunStatus, string>> = {
  succeeded: "Done",
  cancelled: "Stopped",
  timed_out: "Stopped at the time limit",
};

/** Activity Log entry of a Run that ended: a plain title, then the result and the task. */
export function codingActivity(run: Pick<CodingRun, "agent" | "kind" | "status" | "title">) {
  return {
    summary: run.agent
      ? `Worked with ${CODING_AGENT_LABELS[run.agent]}`
      : run.kind === "terminal"
        ? "Ran a command"
        : "Ran a Skill",
    detail: `${RUN_END[run.status] ?? "Did not finish"} · ${run.title.slice(0, 120)}`,
  };
}
