import type { IncomingEmail, PublishedReport, SurfaceCard } from "@duckbot/domain";

/**
 * Surface Runs (M5, M6): a Bot works for a Surface other than its own 1:1 chat. Three kinds:
 *
 * - `delegation`: another Bot handed work over (`delegate_task`, `message_bot`).
 * - `group`: a reply in a Group (`GroupDO`).
 * - `channel`: a reply in a Channel Thread, or a Channel Trigger (`ChannelDO`).
 * - `email` (M8): an inbound email from an allowed sender (Worker `email()` handler). Its card and its answer show
 *   in the 1:1 chat, but the Run reads only its own emails.
 *
 * The caller asks the Bot's `BotAgent` to start a Surface Run. The Run is a normal background Run:
 * it counts against that Bot's daily Run budget, follows that Bot's own Policy, and raises
 * Approvals in that Bot's `ApprovalStore` (and on Desk). The Bot reports progress back with
 * `SurfaceRunEvent`s. Durable Object names come from session-resolved ids only.
 */

export type SurfaceKind = "delegation" | "group" | "channel" | "email";

export interface StartSurfaceRunInput {
  kind: SurfaceKind;
  /** Run id chosen by the caller, so it can record the work before the Run starts. */
  runId?: string;
  /** Delegation id, Group id, Channel id, or email thread id. */
  targetId: string;
  /** Thread of the receiving Bot that holds this work (history across turns). */
  threadId: string;
  /** What the Bot reads (stored as a User-role message in its thread). */
  prompt: string;
  /** Extra system prompt: who is in the Group, how to reply, hop limit. */
  systemPrompt: string;
  /** Plain JSON for the caller (Channel thread id, delegation chain). */
  meta: Record<string, unknown>;
  /**
   * `email` only: the Run and the card go to the chat of the Bot. `threadId` then only holds the earlier
   * messages of this email thread.
   */
  email?: IncomingEmail;
}

export interface StartSurfaceRunResult {
  status: "started" | "run-limit" | "paused";
  runId: string;
}

export type SurfaceRunEvent =
  | { type: "step"; runId: string; botId: string; step: string | null }
  | {
      type: "waiting";
      runId: string;
      botId: string;
      botSlug: string;
      /** Reply text so far (redacted). */
      text: string;
      approvalIds: string[];
      secretRequestIds?: string[];
      /** Reports that the last turn published. */
      reports?: PublishedReport[];
    }
  | { type: "approval"; runId: string; botId: string; approvalId: string; status: string }
  | {
      type: "ended";
      runId: string;
      botId: string;
      status: "done" | "stopped" | "failed";
      /** Final reply (redacted). Empty when the Bot said nothing. */
      text: string;
      failedSteps: number;
      /** `request_secret` cards of the last turn. The Run does not wait for them. */
      secretRequestIds?: string[];
      /** Reports that the last turn published. */
      reports?: PublishedReport[];
    };

/** `surface_runs.meta` of the receiving Bot (continuations after Approvals read it again). */
export interface StoredSurface {
  meta: Record<string, unknown>;
  systemPrompt: string;
}

/** What a Group, a Channel, or a delegating Bot implements to receive Surface Run events. */
export interface SurfaceRunListener {
  surfaceEvent(targetId: string, meta: Record<string, unknown>, event: SurfaceRunEvent): Promise<void>;
}

/**
 * Request Secret Cards and Report cards for the message of the Bot. `UserHub` has the name, the host, and
 * the status of a Secret request. D1 has the state of a Report link.
 */
export function resultCards(event: { secretRequestIds?: string[]; reports?: PublishedReport[] }): SurfaceCard[] {
  return [
    ...(event.secretRequestIds ?? []).map((requestId) => ({ type: "secret-request" as const, requestId })),
    ...(event.reports ?? []).map((report) => ({ type: "report" as const, ...report })),
  ];
}

/** First line of a reply, for Desk titles and notices. */
export function firstLine(text: string, max = 200): string {
  return (
    text
      .split("\n")
      .map((l) => l.trim())
      .find(Boolean)
      ?.slice(0, max) ?? ""
  );
}

/**
 * Transcript lines for a Bot prompt: `Name: text`, newest last, capped in size. The Bot reads
 * other speakers as plain text; only its own Policy decides what it may do.
 */
export function transcript(lines: ReadonlyArray<{ speaker: string; text: string }>, maxChars = 12_000): string {
  const out: string[] = [];
  let size = 0;
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const line = `${lines[i]!.speaker}: ${lines[i]!.text}`;
    if (size + line.length > maxChars && out.length > 0) break;
    out.unshift(line);
    size += line.length + 1;
  }
  return out.join("\n");
}
