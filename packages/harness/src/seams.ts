import type { CodingAgent, IncomingEmail, TriggerEventInput } from "@duckbot/domain";
import type { SurfaceKind } from "./team/surface";

/**
 * Seams for the Proactivity component (Routines, Triggers, Heartbeat, Dreaming, Desk). The
 * harness calls these hooks; the Proactivity component registers them at module load.
 */

export interface BackgroundRunRequest {
  origin: "routine" | "trigger" | "heartbeat" | "dreaming" | "delegation" | "group" | "channel" | "email";
  /** M5/M6: Run id chosen by the caller (Surface Runs record their work first). */
  runId?: string;
  /** Task text for the Bot. Not shown as a User message. */
  prompt: string;
  threadId?: string;
  routineId?: string;
  triggerId?: string;
  /** M3: where the Run executes (`desktop` or `computer` after fallback). */
  execution?: "cloud" | "desktop" | "computer";
  /** M3: scheduled Coding Agent of the Routine. */
  codingAgent?: CodingAgent;
  /**
   * M5/M6 Surface Run (delegation, Group or Channel reply): the prompt is stored as a User-role
   * message in `threadId`, the extra system prompt is added, and progress goes back to the caller.
   */
  surface?: {
    kind: SurfaceKind;
    targetId: string;
    systemPrompt: string;
    meta: Record<string, unknown>;
    /** The card of an incoming email. It is saved with the prompt. */
    email?: IncomingEmail;
  };
}

export interface BackgroundRunResult {
  runId: string;
  status: "started" | "run-limit" | "paused";
}

/** What a hook can do with the Bot that received the event. */
export interface BotHandle {
  userId: string;
  botId: string;
  startBackgroundRun(request: BackgroundRunRequest): Promise<BackgroundRunResult>;
}

export interface ProactivityHooks {
  /** A verified Composio event that started a Trigger of this Bot. Default: log only. */
  onTriggerEvent?: (bot: BotHandle, event: TriggerEventInput) => Promise<void>;
  /** A background Run ended (for Desk `Done while you were away`). */
  onBackgroundRunEnded?: (bot: BotHandle, run: { runId: string; status: string; origin: string }) => Promise<void>;
}

let hooks: ProactivityHooks = {};

export function registerProactivityHooks(next: ProactivityHooks): void {
  hooks = { ...hooks, ...next };
}

export function proactivityHooks(): ProactivityHooks {
  return hooks;
}

// ---------------------------------------------------------------------------------------------
// Executor seam (M3): Desktop and Computer Runs. Cloud Runs always have an executor.
// ---------------------------------------------------------------------------------------------

export type ExecutorProbe = (target: "cloud" | "desktop" | "computer", bot: { botId: string }) => Promise<boolean>;

let executorProbe: ExecutorProbe = async (target) => target === "cloud";

/** M3 registers the Bridge / Instabox probe here. Without it, Desktop and Computer Routines are Missed Runs. */
export function registerExecutorProbe(probe: ExecutorProbe): void {
  executorProbe = probe;
}

export function executorAvailable(target: "cloud" | "desktop" | "computer", bot: { botId: string }): Promise<boolean> {
  return executorProbe(target, bot);
}
