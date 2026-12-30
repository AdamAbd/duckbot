import type {
  CodingAgent,
  CodingRunKind,
  CodingRunStatus,
  PermissionDecision,
  SessionEventType,
  VendorEffortValue,
} from "@duckbot/domain";

/**
 * Executor seam (ADR 0001): the Bot schedules, a Desktop or a Computer executes. `BotAgent`
 * owns the Run record; an executor only starts, feeds input to, and stops a process. Events come
 * back through `ExecutorSink` (Computer: the poll loop; Desktop: `DesktopRelay` -> `BotAgent`).
 */

export interface ExecutorStart {
  runId: string;
  kind: CodingRunKind;
  agent: CodingAgent | null;
  /** Coding Agent task text, or the shell command of a `terminal` / `skill-script` Run. */
  prompt: string;
  mode: "interactive" | "scheduled";
  privateChat?: boolean;
  readOnly?: boolean;
  projectDir: string | null;
  branch: string | null;
  budgetSeconds: number;
  model?: string;
  effort?: VendorEffortValue;
  /** Codex only. */
  speed?: "fast";
  auth: "api_key" | "local_login";
  /** Desktop only: per-Run values (BYOK key). Never stored, never logged. */
  secretEnv: Record<string, string>;
  /** Computer only: placeholder or proxy settings (never values). */
  env: Record<string, string>;
  /** Skill script file to place before running (Computer). */
  file?: { path: string; content: string };
}

export interface ExecutorOutput {
  seq?: number;
  type: SessionEventType;
  text?: string;
  tool?: string;
}

export interface ExecutorDone {
  seq?: number;
  status: Extract<CodingRunStatus, "succeeded" | "failed" | "cancelled" | "timed_out">;
  exitCode?: number;
  branch?: string;
  commit?: string;
  pullRequestUrl?: string;
  summary?: string;
}

export interface ExecutorSink {
  output(runId: string, event: ExecutorOutput): Promise<void>;
  permission(
    runId: string,
    request: {
      seq?: number;
      requestId: string;
      tool: string;
      summary: string;
      detail?: string;
      command?: string;
      input?: Record<string, unknown>;
    },
  ): Promise<void>;
  done(runId: string, done: ExecutorDone): Promise<void>;
}

export interface CodingExecutor {
  readonly kind: "desktop" | "computer";
  start(request: ExecutorStart): Promise<{ worktree: string | null; branch: string | null }>;
  input(
    runId: string,
    input: { type: "message"; text: string } | { type: "permission"; requestId: string; decision: PermissionDecision },
  ): Promise<void>;
  readExitCode?(runId: string): Promise<number | null>;
  cancel(runId: string, reason: "user" | "pause_all" | "budget" | "revoked"): Promise<void>;
}

/** Coded executor error. `code` is a bridge error code (bridge-protocol.md §10). */
export class ExecutorError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "ExecutorError";
  }
}
