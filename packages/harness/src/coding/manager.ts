import {
  CODING_AGENT_KEYS,
  CODING_AGENT_LABELS,
  authModeFor,
  codingRunBranch,
  DEFAULT_CODING_RUN_SECONDS,
  decide,
  defaultCodingAuth,
  deletesData,
  isCodingRunActive,
  KILL_SWITCH_TARGET_MS,
  PRIVATE_FOLDER,
  type ActionClass,
  type AllowedFolder,
  type Approval,
  type ApprovalClosedBy,
  type CodingAgent,
  type CodingAuthSource,
  type CodingExecutor as ExecutorKind,
  type CodingPlace,
  codingTaskFits,
  placeFolder,
  type CodingOutputChunk,
  type CodingRun,
  type CodingRunDetail,
  type CodingRunKind,
  type DesktopView,
  type PermissionDecision,
  type Policy,
  type PolicyLevel,
  type VendorEffortValue,
} from "@duckbot/domain";
import * as schema from "@duckbot/db/bot-agent";
import { and, desc, eq, inArray, isNull, lte, or } from "drizzle-orm";
import type { DrizzleSqliteDODatabase } from "drizzle-orm/durable-sqlite";
import { redactLikelySecrets } from "../memory/memory-store";
import { errorFields, logEvent, secretForms } from "../observability/log";
import type { ApprovalStore } from "../permissions/approval-store";
import { needsAutoReview, type ReviewAction } from "../permissions/auto-review";
import { SecretLedger } from "../permissions/redaction";
import type { RelayResult } from "../relay/relay-core";
import {
  ExecutorError,
  type CodingExecutor,
  type ExecutorDone,
  type ExecutorOutput,
  type ExecutorSink,
} from "./executors";
import { computerFolder, isolatedOnComputer, safeComputerDir } from "../computer/computer-executor";
import { clipComputerOutput } from "./vendors";
import { vendorGate } from "./vendor-gate";

type Db = DrizzleSqliteDODatabase<typeof schema>;

/** The part of `DesktopRelay` the manager uses (RPC stub or an in-process fake in tests). */
export interface RelayPort {
  pickDesktop(): Promise<string | null>;
  getDesktop(desktopId: string): Promise<DesktopView | null>;
  listDesktops(): Promise<DesktopView[]>;
  startSession(
    botName: string,
    desktopId: string,
    payload: { runId: string } & Record<string, unknown>,
  ): Promise<RelayResult>;
  sessionInput(desktopId: string, payload: Record<string, unknown>): Promise<RelayResult>;
  cancelRun(runId: string, reason: string): Promise<RelayResult>;
  cancelAll(botName: string | null, reason: string): Promise<{ stopped: string[] }>;
}

export interface ComputerPort {
  /*
   * `computerId`: the Computer of the Model Slot or of the Run. Absent: the one of `Runs on` in the Bot Panel. A
   * Computer that is not in the account of the User gives null.
   */
  /** The Computer executor (Instabox machine running), or null when no Computer is set up. */
  executor(
    computerId?: string,
    pinnedFolder?: string,
    wake?: boolean,
  ): Promise<{ executor: CodingExecutor; computerId: string; name: string; folder: string | null } | null>;
  /** Name and base folder of the selected Computer (no wake). */
  describe(
    computerId?: string,
  ): Promise<{ confirm?: () => Promise<void>; computerId: string; name: string; folder: string | null } | null>;
  /** True when a Computer exists and the key is in Vault (no wake). */
  available(computerId?: string): Promise<boolean>;
}

export interface CodingDeps {
  db: Db;
  botId: string;
  /** `BotAgent` name (`userId:botId`), for relay routing. */
  botName: string;
  kv: KVNamespace;
  now: () => number;
  approvals: () => ApprovalStore;
  /** Policy of the Bot now (read for each permission prompt, so a change applies to active Runs). */
  policy: () => Policy;
  /** Auto-Review of one action (Background Model). It can throw: then the User answers. */
  review: (action: ReviewAction, userRequest: string) => Promise<boolean>;
  agentEnabled: (id: string, agent: CodingAgent) => Promise<boolean>;
  claimAgent: (id: string, agent: CodingAgent) => Promise<boolean>;
  relay: () => Promise<RelayPort>;
  computer: ComputerPort;
  /** Vault and pattern redaction also apply to Runs without a Coding Agent. */
  redactionValues: () => Promise<string[]>;
  /** BYOK value for a Desktop Run (Vault, host-bound). Throws when missing. */
  secretValue: (name: string, url: string) => Promise<string>;
  /** Computer env for a Coding Agent: Agent Vault proxy settings or nothing (Instabox Secret placeholders). */
  computerEnv: (agent: CodingAgent) => Promise<{ env: Record<string, string>; authSource: CodingAuthSource }>;
  /** Bot setting `workingFolder` (read-only Desktop folder chosen in the Bot Panel). */
  workingFolder: () => string | null;
  broadcast: (event: string, value: unknown) => void;
  onApproval: (approval: Approval, background: boolean) => Promise<void>;
  /** Run finished (Activity Log, Desk). */
  onEnded?: (run: CodingRun) => Promise<void>;
}

/** One permission prompt of a Coding Agent (`session.permission`). */
export interface PermissionPrompt {
  seq?: number;
  requestId: string;
  tool: string;
  summary: string;
  detail?: string;
  /** Full text of the action. Absent: `detail` can be cut. */
  command?: string;
  /** The other values of the tool call. */
  input?: Record<string, unknown>;
  /** Folder of the action, when it is not the Run folder. */
  folder?: string;
  /** The Desktop checked that the action stays in the Run folder. */
  contained?: boolean;
}

export interface StartInput {
  kind: CodingRunKind;
  agent: CodingAgent | null;
  /** Task text (Coding Agent) or shell command (terminal, skill script). */
  prompt: string;
  executor?: ExecutorKind;
  desktopId?: string;
  /** Cloud Computer that the User selected with the Coding Agent. */
  computerId?: string;
  pinnedFolder?: boolean;
  projectTask?: string;
  privateChat?: boolean;
  readOnly?: boolean;
  projectDir?: string;
  model?: string;
  effort?: VendorEffortValue;
  /** Codex only. */
  speed?: "fast";
  auth?: "api_key" | "local_login";
  mode: "interactive" | "scheduled";
  turnRunId?: string | null;
  threadId?: string | null;
  routineId?: string | null;
  toolCallId?: string | null;
  budgetSeconds?: number;
  /** Desktop missing: use the Computer (scheduled fallback). */
  allowFallback?: boolean;
  file?: { path: string; content: string };
  checkSkill?: () => Promise<void>;
  /** Stop of the turn. No Run starts after it. */
  signal?: AbortSignal;
}

export const CODING_EVENTS = {
  output: "duckbot.coding-output",
  run: "duckbot.coding-run",
} as const;

const MAX_OUTPUT_ROWS = 2000;
const STOP_UNCONFIRMED = "stop_unconfirmed";
/** An older Desktop app cuts `detail` at 4000 bytes, on a character boundary. */
const CUT_DETAIL_BYTES = 4000 - 3;

/** Is `path` inside one of the allowed folders? (Server-side check; the daemon checks again.) */
export function insideAllowedFolder(path: string, folders: ReadonlyArray<AllowedFolder>): boolean {
  if (!path.startsWith("/") || path.split("/").some((p) => p === "..")) return false;
  const norm = path.replace(/\/+$/, "");
  return folders.some((f) => {
    const base = f.path.replace(/\/+$/, "");
    return norm === base || norm.startsWith(`${base}/`);
  });
}

/** Longest suffix of left that is also a prefix of right. */
function overlap(left: string, right: string): number {
  if (!right) return 0;
  let start = left.indexOf(right[0]!, Math.max(0, left.length - right.length));
  while (start >= 0) {
    if (right.startsWith(left.slice(start))) return left.length - start;
    start = left.indexOf(right[0]!, start + 1);
  }
  return 0;
}

/** A Computer can send each line of one Secret in a separate output event. */
class RunLedger extends SecretLedger {
  private readonly forms = new Set<string>();
  private readonly continuations = new Map<string, string>();
  private readonly shortLines = new Set<string>();

  override add(value: string | null | undefined): void {
    super.add(value);
    if (!value) return;
    for (const form of secretForms(value)) this.forms.add(form);
    for (const line of value.split(/[\r\n]+/)) {
      if (line.length >= 4) {
        super.add(line);
        if (line !== value) for (const form of secretForms(line)) this.forms.add(form);
      } else if (line) {
        // secretForms skips short values. Match them across deltas and inside a single event.
        this.forms.add(line);
        this.shortLines.add(line);
      }
    }
  }

  // Keep only a matching prefix in memory. No partial Secret can enter the first event.
  private maskEdges(field: string, text: string, afterGap: boolean): string {
    const previous = this.continuations.get(field) ?? "";
    const combined = previous + text;
    let head = 0;
    let tail = 0;
    for (const form of this.forms) {
      if (afterGap) head = Math.max(head, overlap(form, text));
      if (previous) {
        const start = combined.lastIndexOf(form, previous.length - 1);
        if (start >= 0) head = Math.max(head, start + form.length - previous.length);
      }
      tail = Math.max(tail, overlap(combined, form));
    }
    if (tail) this.continuations.set(field, combined.slice(-tail));
    else this.continuations.delete(field);
    if (tail + head >= text.length && text) return "[secret]";
    return (head ? "[secret]" : "") + text.slice(head, text.length - tail) + (tail ? "[secret]" : "");
  }

  output(text: string, field?: string, afterGap = false): string {
    let safe = this.redact(text);
    if (field) {
      // Every Coding Agent can send text deltas of any size. Other Desktop fields have byte limits.
      const streamed = field === "text";
      const bytes = streamed ? 0 : new TextEncoder().encode(text).length;
      const clipped = [100, 2000, 4000, 16_384].some((limit) => bytes <= limit && bytes >= limit - 3);
      if (streamed || afterGap || clipped || this.continuations.has(field)) {
        safe = this.maskEdges(field, safe, afterGap);
      }
    }
    safe = redactLikelySecrets(safe);
    // The standard ledger skips values shorter than four characters.
    for (const line of this.shortLines) if (safe.includes(line)) return "[redacted]";
    return safe;
  }
}

export class CodingRunManager implements ExecutorSink {
  private readonly ledgers = new Map<string, RunLedger>();
  /** Task text of each active Run, for Auto-Review. */
  private readonly prompts = new Map<string, string>();
  private readonly waiters = new Map<string, Array<(run: CodingRun) => void>>();
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  /** Number of `cancelAll` calls. `start` compares it, because a Run without a row is not in `active()`. */
  private stops = 0;
  private readonly cancelling = new Map<string, "user" | "pause_all" | "budget" | "revoked">();
  // Keep Stop bound to its Run. A new Run must check the current key and machine state.
  private readonly computerExecutors = new Map<string, CodingExecutor | null>();

  constructor(private readonly d: CodingDeps) {}

  // ---------------------------------------------------------------- records

  private row(runId: string) {
    return this.d.db.select().from(schema.codingRuns).where(eq(schema.codingRuns.id, runId)).get();
  }

  private toRun(r: typeof schema.codingRuns.$inferSelect): CodingRun {
    return {
      id: r.id,
      botId: this.d.botId,
      kind: r.kind,
      agent: r.agent,
      executor: r.executor,
      desktopId: r.desktopId,
      computerId: r.computerId,
      toolCallId: r.toolCallId,
      computerName: r.computerName,
      folder: r.folder ?? r.projectDir,
      authSource: r.authSource,
      mode: r.mode,
      turnRunId: r.turnRunId,
      threadId: r.threadId,
      routineId: r.routineId,
      title: r.outputRedacted ? r.title : "[redacted]",
      projectDir: r.projectDir,
      worktree: r.worktree,
      branch: r.branch,
      commit: r.commitSha,
      pullRequestUrl: r.pullRequestUrl,
      summary: r.outputRedacted ? r.summary : null,
      status: r.status,
      exitCode: r.exitCode,
      errorCode: r.errorCode,
      budgetSeconds: r.budgetSeconds,
      startedAt: new Date(r.startedAt).toISOString(),
      endedAt: r.endedAt === null ? null : new Date(r.endedAt).toISOString(),
    };
  }

  get(runId: string): CodingRun | null {
    const r = this.row(runId);
    return r ? this.toRun(r) : null;
  }

  list(limit = 50, computerId?: string): CodingRun[] {
    return this.d.db
      .select()
      .from(schema.codingRuns)
      .where(
        computerId
          ? and(eq(schema.codingRuns.executor, "computer"), eq(schema.codingRuns.computerId, computerId))
          : undefined,
      )
      .orderBy(desc(schema.codingRuns.startedAt))
      .limit(Math.min(limit, 200))
      .all()
      .map((r) => this.toRun(r));
  }

  async blocksControl(targetId: string): Promise<boolean> {
    const conflicts = this.controlConflicts(targetId);
    if (!conflicts.length) return false;
    if (conflicts.some((run) => isCodingRunActive(run.status))) return true;
    // Polling can end before the process exits. Check the original Computer without waking it.
    try {
      const computer = await this.d.computer.executor(targetId, undefined, false);
      if (computer?.computerId !== targetId || !computer.executor.readExitCode) return true;
      for (const run of conflicts) {
        const exitCode = await computer.executor.readExitCode(run.id);
        if (exitCode === null) return true;
        this.update(run.id, { errorCode: null, exitCode });
      }
    } catch {
      return true;
    }
    return this.controlConflicts(targetId).length > 0;
  }

  private controlConflicts(targetId: string) {
    const runs = schema.codingRuns;
    return this.d.db
      .select({ id: runs.id, status: runs.status })
      .from(runs)
      .where(
        and(
          eq(runs.executor, "computer"),
          eq(runs.computerId, targetId),
          or(inArray(runs.status, ["starting", "running", "waiting"]), eq(runs.errorCode, STOP_UNCONFIRMED)),
        ),
      )
      .all();
  }

  active(): CodingRun[] {
    return this.d.db
      .select()
      .from(schema.codingRuns)
      .where(inArray(schema.codingRuns.status, ["starting", "running", "waiting"]))
      .all()
      .map((r) => this.toRun(r));
  }

  outputOf(runId: string, afterSeq = 0): CodingOutputChunk[] {
    if (!this.row(runId)?.outputRedacted) return [];
    return this.d.db
      .select()
      .from(schema.codingRunOutput)
      .where(eq(schema.codingRunOutput.runId, runId))
      .orderBy(desc(schema.codingRunOutput.seq))
      .limit(MAX_OUTPUT_ROWS)
      .all()
      .filter((o) => o.seq > afterSeq)
      .reverse()
      .map((o) => ({
        runId: o.runId,
        ...(o.gapsBefore ? { gapsBefore: o.gapsBefore } : {}),
        seq: o.seq,
        type: o.type,
        text: o.text,
        tool: o.tool,
        at: new Date(o.at).toISOString(),
      }));
  }

  detail(runId: string): CodingRunDetail | null {
    const row = this.row(runId);
    return row
      ? {
          run: this.toRun(row),
          output: this.outputOf(runId),
          ...(row.pendingGaps ? { pendingGaps: row.pendingGaps } : {}),
          ...(row.removedRows ? { removedRows: row.removedRows } : {}),
        }
      : null;
  }

  private broadcastRun(runId: string): void {
    const run = this.get(runId);
    if (run) this.d.broadcast(CODING_EVENTS.run, { run });
  }

  private update(runId: string, patch: Partial<typeof schema.codingRuns.$inferInsert>): void {
    this.d.db.update(schema.codingRuns).set(patch).where(eq(schema.codingRuns.id, runId)).run();
  }

  // ---------------------------------------------------------------- start

  private async desktopExecutor(desktopId: string): Promise<CodingExecutor> {
    const relay = await this.d.relay();
    const unwrap = (r: RelayResult) => {
      if (!r.ok) throw new ExecutorError(r.error.code, r.error.message);
      return r.payload;
    };
    return {
      kind: "desktop",
      start: async (req) => {
        const payload = unwrap(
          await relay.startSession(this.d.botName, desktopId, {
            runId: req.runId,
            agent: req.agent,
            projectDir: req.projectDir,
            readOnly: req.readOnly,
            prompt: req.prompt,
            mode: req.mode,
            auth: req.auth,
            model: req.model,
            // An older Desktop app refuses a different `effort`, and ignores the new fields.
            effort: req.effort === "xhigh" || req.effort === "max" ? "high" : req.effort,
            ...(req.effort === "xhigh" || req.effort === "max" ? { exactEffort: req.effort } : {}),
            ...(req.speed ? { speed: req.speed } : {}),
            secretEnv: req.secretEnv,
            budget: { maxSeconds: req.budgetSeconds },
            branch: req.branch,
            baseRef: "HEAD",
          }),
        ) as { worktree: string; branch: string };
        return { worktree: payload.worktree, branch: payload.branch };
      },
      input: async (runId, input) => {
        unwrap(await relay.sessionInput(desktopId, { runId, ...input }));
      },
      cancel: async (runId, reason) => {
        unwrap(await relay.cancelRun(runId, reason));
      },
    };
  }

  private async computer(computerId?: string, pinnedFolder?: string) {
    const c = await this.d.computer.executor(computerId, pinnedFolder);
    if (!c) throw new ExecutorError("no_executor", "Set up a Computer or pair a Desktop first");
    return c;
  }

  /**
   * Choose where a Run executes: an online Desktop, else the Computer (when allowed). A Desktop that
   * the User selected stays the choice while it is offline. `executor` is null when none can take it.
   */
  private async choose(
    input: StartInput,
  ): Promise<{ executor: ExecutorKind | null; desktop: DesktopView | null; online: boolean }> {
    let desktop: DesktopView | null = null;
    if (input.executor !== "computer" && input.kind === "coding-agent") {
      const relay = await this.d.relay();
      const desktopId = input.desktopId ?? (await relay.pickDesktop());
      desktop = desktopId ? await relay.getDesktop(desktopId) : null;
      if (input.desktopId && !desktop && !input.allowFallback)
        throw new ExecutorError("no_executor", "This Desktop was removed. Choose another computer.");
      const online = desktop?.presence === "online";
      if (online || (input.executor === "desktop" && !input.allowFallback))
        return { executor: "desktop", desktop, online };
    }
    if (await this.d.computer.available(input.computerId)) return { executor: "computer", desktop: null, online: true };
    return { executor: null, desktop, online: false };
  }

  private async place(input: StartInput): Promise<{ executor: ExecutorKind; desktop: DesktopView | null }> {
    const { executor, desktop, online } = await this.choose(input);
    if (executor && online) return { executor, desktop };
    if (executor)
      throw new ExecutorError("offline", desktop ? `${desktop.name} is ${desktop.presence}` : "No Desktop is paired");
    if (input.executor === "computer" || input.computerId)
      throw new ExecutorError("no_executor", "This Computer is unavailable. Choose another computer or check its key.");
    throw new ExecutorError("no_executor", "No Desktop is online and no Computer is set up");
  }

  /** Project folder that a Desktop Run asks for. Null: the private folder of the Bot. */
  private desktopFolder(input: StartInput): string | null {
    return input.projectDir ?? (input.pinnedFolder ? null : this.d.workingFolder());
  }

  /** Branch that all Runs of one coding task share. */
  private async taskBranch(projectDir: string, projectTask: string): Promise<string> {
    const digest = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(JSON.stringify([this.d.botName, projectDir, projectTask])),
    );
    return (
      "duckbot/task_" + Array.from(new Uint8Array(digest).slice(0, 12), (b) => b.toString(16).padStart(2, "0")).join("")
    );
  }

  /** Where `start(input)` would work, for the Approval that comes before the Run. Starts nothing. */
  async placeOf(input: StartInput): Promise<CodingPlace> {
    const agent = input.agent;
    const { executor, desktop } = await this.choose(input);
    if (executor === "computer" || input.executor === "computer") {
      const computer = await this.d.computer.describe(input.computerId);
      return {
        agent,
        computer: computer?.name ?? null,
        folder: computer && computerFolder(this.d.botId, computer.folder, input.projectDir ?? null),
        actionFolder: null,
        branch: { kind: isolatedOnComputer(input, computer?.folder ?? null) ? "new" : "none" },
        account: (agent && (await this.d.computerEnv(agent).catch(() => null))?.authSource) || null,
      };
    }
    const project = this.desktopFolder(input);
    return {
      agent,
      computer: desktop?.name ?? null,
      folder: project ?? PRIVATE_FOLDER,
      actionFolder: null,
      branch:
        !project || input.readOnly
          ? { kind: "none" }
          : input.projectTask
            ? { kind: "name", name: await this.taskBranch(project, input.projectTask) }
            : { kind: "new" },
      account: agent && (input.auth ?? defaultCodingAuth(agent)),
    };
  }

  async start(input: StartInput): Promise<CodingRun> {
    const runId = `run_${crypto.randomUUID().replace(/-/g, "")}`;
    const budgetSeconds = Math.min(input.budgetSeconds ?? DEFAULT_CODING_RUN_SECONDS, 4 * 3600);
    if (input.kind === "coding-agent" && input.mode === "scheduled")
      throw new ExecutorError("auth_not_allowed", "Scheduled Runs use BYOK Models only.");
    const stops = this.stops;
    const { executor, desktop } = await this.place(input);
    const agent = input.kind === "coding-agent" ? input.agent : null;
    if (input.kind === "coding-agent" && !agent) throw new ExecutorError("invalid_payload", "Choose a Coding Agent");

    if (agent && !codingTaskFits(input.prompt, executor))
      throw new ExecutorError("invalid_payload", "This task is too long for a Coding Agent. Send less text.");

    // Auth and vendor policy (KV, checked before every Run: `blocked` stops new Runs at once).
    let auth: "api_key" | "local_login" = agent ? (input.auth ?? defaultCodingAuth(agent)) : "api_key";
    let authSource: CodingAuthSource | null = null;
    const secretEnv: Record<string, string> = {};
    let env: Record<string, string> = {};
    // Keep the original values until this Run ends, even if another Turn refreshes Vault.
    const ledger = new RunLedger();
    try {
      ledger.addAll(await this.d.redactionValues());
    } catch {
      throw new ExecutorError("auth_not_allowed", "Cannot check all Secret values. Check Vault and try again.");
    }
    if (
      agent === "opencode" &&
      (!desktop?.agents.some(
        (a) => a.agent === "opencode" && a.installed && a.version === "2.7.0" && a.authMethods.includes("api_key"),
      ) ||
        !input.privateChat ||
        input.mode !== "interactive" ||
        executor !== "desktop" ||
        auth !== "api_key")
    )
      throw new ExecutorError("auth_not_allowed", "OpenCode needs direct chat on a Desktop and a BYOK Key");
    if (agent) {
      if (executor === "computer") {
        if (agent === "agy") throw new ExecutorError("auth_not_allowed", "Antigravity runs only on a Desktop");
        auth = "api_key";
        const computerEnv = await this.d.computerEnv(agent);
        env = computerEnv.env;
        authSource = computerEnv.authSource;
      } else {
        authSource = auth;
      }
      const gate = await vendorGate(this.d.kv, agent, input.mode, authModeFor(authSource ?? auth));
      if (!gate.ok) {
        throw new ExecutorError(
          "vendor_blocked",
          gate.reason === "vendor-blocked"
            ? `${CODING_AGENT_LABELS[agent]} is paused by Duck Bot right now`
            : `${CODING_AGENT_LABELS[agent]} cannot run this way`,
        );
      }
      if (executor === "desktop" && auth === "api_key") {
        const key = CODING_AGENT_KEYS[agent];
        if (!key) throw new ExecutorError("auth_not_allowed", "Use the local sign-in for this Coding Agent");
        try {
          const value = await this.d.secretValue(key.secretName, `https://${key.host}/`);
          secretEnv[key.env] = value;
          ledger.add(value);
        } catch {
          throw new ExecutorError("auth_not_allowed", `Add your ${key.secretName} to Vault first`);
        }
      }
    }

    // Folder: Desktop allowlist (checked here and again on the Desktop), or the Bot directory on a Computer.
    let projectDir: string | null = executor === "computer" ? safeComputerDir(input.projectDir ?? null) : null;
    if (executor === "desktop") {
      const folders = desktop?.folders ?? [];
      projectDir = this.desktopFolder(input);
      if (!projectDir && input.privateChat && input.mode === "interactive" && agent) {
        const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(this.d.botName));
        projectDir = "@bot/" + Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
      } else if (!projectDir || !insideAllowedFolder(projectDir, folders)) {
        throw new ExecutorError("folder_not_allowed", "This folder is not allowed on the Desktop");
      }
    }

    const title = ledger.output(input.prompt).split("\n")[0]?.slice(0, 120) || "Run";
    let branch = agent ? codingRunBranch(runId) : null;
    if (
      agent &&
      executor === "desktop" &&
      input.projectTask &&
      projectDir &&
      !projectDir.startsWith("@bot/") &&
      !input.readOnly
    ) {
      branch = await this.taskBranch(projectDir, input.projectTask);
    }
    const computer = executor === "computer" ? await this.d.computer.describe(input.computerId) : null;
    if (executor === "computer" && !computer)
      throw new ExecutorError("no_executor", "Set up a Computer or pair a Desktop first");
    if (agent) {
      const id = desktop?.id ?? computer?.computerId;
      if (!id || !(await this.d.agentEnabled(id, agent)))
        throw new ExecutorError("auth_not_allowed", "This coding agent is off. Choose another coding agent.");
    }
    // `Pause all Runs` or Stop of the turn came during the checks above. No `await` between this check and the insert.
    if (this.stops !== stops || input.signal?.aborted)
      throw new ExecutorError("cancelled", "Stopped before the Run started");
    this.d.db
      .insert(schema.codingRuns)
      .values({
        id: runId,
        kind: input.kind,
        agent,
        executor,
        desktopId: desktop?.id ?? null,
        computerId: computer?.computerId ?? null,
        computerName: desktop?.name ?? computer?.name ?? null,
        folder: computer
          ? computerFolder(this.d.botId, computer.folder, projectDir)
          : projectDir
            ? placeFolder(projectDir)
            : null,
        authSource,
        mode: input.mode,
        turnRunId: input.turnRunId ?? null,
        threadId: input.threadId ?? null,
        routineId: input.routineId ?? null,
        toolCallId: input.toolCallId ?? null,
        title,
        projectDir: projectDir?.startsWith("@bot/") ? null : projectDir,
        worktree: null,
        branch: projectDir?.startsWith("@bot/") || input.readOnly ? null : branch,
        commitSha: null,
        pullRequestUrl: null,
        summary: null,
        status: "starting",
        exitCode: null,
        errorCode: null,
        budgetSeconds,
        outputRedacted: true,
        lastSeq: 0,
        startedAt: this.d.now(),
        endedAt: null,
      })
      .run();
    this.ledgers.set(runId, ledger);
    this.prompts.set(runId, input.prompt);
    // A null executor means this Computer is waking. Stop can still prevent the launch.
    if (computer) this.computerExecutors.set(runId, null);
    this.broadcastRun(runId);
    logEvent("info", "coding.run_started", { botId: this.d.botId, runId, kind: input.kind, backend: executor });

    try {
      // The Run is visible now. Refuse launch if removal won after the first check.
      if (agent && !(await this.d.claimAgent(desktop?.id ?? computer!.computerId, agent)))
        throw new ExecutorError(
          "auth_not_allowed",
          "This coding agent is off or updating. Choose another coding agent.",
        );
      let exec: CodingExecutor;
      if (executor === "desktop") exec = await this.desktopExecutor(desktop!.id);
      else {
        await computer!.confirm?.();
        if (!this.computerExecutors.has(runId)) return this.get(runId)!;
        const c = await this.computer(computer!.computerId, computer!.folder ?? undefined);
        if (!this.computerExecutors.has(runId)) return this.get(runId)!;
        if (c.computerId !== computer!.computerId)
          throw new ExecutorError("no_executor", "This Computer was removed. Choose another computer.");
        exec = c.executor;
        this.computerExecutors.set(runId, exec);
        this.update(runId, {
          computerId: c.computerId,
          computerName: c.name,
          folder: computerFolder(this.d.botId, c.folder, projectDir),
        });
      }
      // A stop can arrive while the Computer starts. Check again before sending the script.
      if (input.checkSkill) await input.checkSkill();
      if (!isCodingRunActive(this.row(runId)!.status)) return this.get(runId)!;
      const started = await exec.start({
        privateChat: input.privateChat,
        readOnly: input.readOnly,
        runId,
        kind: input.kind,
        agent,
        prompt: input.prompt,
        model: input.model,
        effort: input.effort,
        speed: input.speed,
        mode: input.mode,
        projectDir,
        branch,
        budgetSeconds,
        auth,
        secretEnv,
        env,
        ...(input.file ? { file: input.file } : {}),
      });
      const current = this.row(runId);
      const requested = this.cancelling.get(runId);
      if (current && (requested || !isCodingRunActive(current.status))) {
        // Stop came while the executor started this Run: that cancel can be too early to stop it.
        if (current.errorCode === "revoked") {
          void exec.cancel(runId, "revoked").catch(() => logEvent("warn", "coding.cancel_failed", { runId }));
          return this.get(runId)!;
        }
        this.update(runId, { worktree: started.worktree });
        await exec
          .cancel(runId, requested ?? "user")
          .catch((error: unknown) => logEvent("warn", "coding.cancel_failed", { runId, ...errorFields(error) }));
        if (isCodingRunActive(this.row(runId)!.status)) {
          this.finalize(runId, { status: requested === "budget" ? "timed_out" : "cancelled", summary: "Stopped" });
        }
        this.broadcastRun(runId);
        return this.get(runId)!;
      }
      if (current && current.status === "starting") {
        this.update(runId, { status: "running", worktree: started.worktree, branch: started.branch || null });
      } else {
        this.update(runId, { worktree: started.worktree });
      }
    } catch (error) {
      const code = error instanceof ExecutorError ? error.code : "internal";
      const summary = error instanceof ExecutorError ? error.message : "The Run did not start";
      const requested = this.cancelling.get(runId);
      const current = this.row(runId);
      if (requested) {
        this.finalize(runId, { status: requested === "budget" ? "timed_out" : "cancelled", summary: "Stopped" });
      } else if (current && isCodingRunActive(current.status)) {
        this.finalize(runId, { status: "failed", summary }, code);
      }
      throw error;
    }
    this.broadcastRun(runId);
    this.timers.set(
      runId,
      setTimeout(() => void this.cancel(runId, "budget").catch(() => undefined), budgetSeconds * 1000),
    );
    return this.get(runId)!;
  }

  private executorFor(run: CodingRun): Promise<CodingExecutor> {
    if (run.executor === "desktop") return this.desktopExecutor(run.desktopId!);
    const active = this.computerExecutors.get(run.id);
    return active ? Promise.resolve(active) : this.computer(run.computerId ?? undefined).then((c) => c.executor);
  }

  // ---------------------------------------------------------------- events (ExecutorSink)

  /** Next output seq; drops a duplicate daemon seq. */
  private claimSeq(runId: string, seq: number | undefined, output = false) {
    const r = this.row(runId);
    if (!r || !isCodingRunActive(r.status)) return null;
    const next = seq ?? r.lastSeq + 1;
    if (next <= r.lastSeq) return null;
    // Metadata and permission requests use the same counter. Only a jump means a lost event.
    const gaps =
      next > r.lastSeq + 1 ? [...(r.pendingGaps ?? []), { from: r.lastSeq + 1, to: next - 1 }] : r.pendingGaps;
    this.update(runId, { lastSeq: next, pendingGaps: output ? null : gaps });
    return { seq: next, gapsBefore: gaps, removedRows: r.removedRows };
  }

  private redact(runId: string, text: string | undefined, desktopField?: string, afterGap = false): string | null {
    if (text === undefined) return null;
    const ledger = this.ledgers.get(runId);
    // A restarted host has no ledger of the values that this Run received.
    if (!ledger) return "[redacted]";
    return ledger.output(text, desktopField, afterGap);
  }

  async output(runId: string, event: ExecutorOutput): Promise<void> {
    const claimed = this.claimSeq(runId, event.seq, true);
    if (!claimed) return;
    const { seq, gapsBefore, removedRows } = claimed;
    const desktop = event.seq !== undefined;
    const field = desktop || event.type === "text" ? event.type : undefined;
    const safe = this.redact(runId, event.text, field, Boolean(gapsBefore?.length));
    const text = safe === null ? null : desktop ? safe.slice(0, 16_384) : clipComputerOutput(event.type, safe);
    const tool = this.redact(runId, event.tool, desktop ? "tool" : undefined)?.slice(0, 16_384) ?? null;
    const at = this.d.now();
    this.d.db
      .insert(schema.codingRunOutput)
      .values({ runId, seq, type: event.type, text, tool, at, gapsBefore })
      .onConflictDoNothing()
      .run();
    if (seq > MAX_OUTPUT_ROWS) {
      // Desktop permissions and metadata also consume sequence numbers.
      const rows = schema.codingRunOutput;
      const obsolete = this.d.db
        .select({ seq: rows.seq })
        .from(rows)
        .where(eq(rows.runId, runId))
        .orderBy(desc(rows.seq))
        .limit(1)
        .offset(MAX_OUTPUT_ROWS)
        .get();
      if (obsolete) {
        this.update(runId, { removedRows: removedRows + 1 });
        this.d.db
          .delete(rows)
          .where(and(eq(rows.runId, runId), lte(rows.seq, obsolete.seq)))
          .run();
      }
    }
    const r = this.row(runId);
    this.d.broadcast(CODING_EVENTS.output, {
      runId,
      threadId: r?.threadId ?? null,
      seq,
      ...(gapsBefore ? { gapsBefore } : {}),
      type: event.type,
      text,
      tool,
      at: new Date(at).toISOString(),
    });
  }

  /**
   * Policy decision for one Coding Agent prompt. `allow` needs an action that stays in the Run
   * folder (`contained`): a request to leave the vendor sandbox always asks. A delete always asks.
   * With Auto-Review on, `review` means that the Background Model must allow it first.
   */
  private decidePermission(
    run: CodingRun,
    req: PermissionPrompt,
  ): { level: PolicyLevel | "review"; actionClass: ActionClass } {
    const policy = this.d.policy();
    const execute = decide(
      policy,
      "execute",
      run.projectDir ? { executeTarget: { kind: "directory", value: run.projectDir } } : {},
    );
    if (execute === "deny") return { level: "deny", actionClass: "execute" };
    if (req.tool === "Bash" && deletesData(req.command ?? req.detail ?? req.summary)) {
      return { level: decide(policy, "destructive"), actionClass: "destructive" };
    }
    if (execute !== "allow" || req.contained !== true) return { level: "ask", actionClass: "execute" };
    return { level: needsAutoReview(policy, "execute") ? "review" : "allow", actionClass: "execute" };
  }

  private async review(run: CodingRun, req: PermissionPrompt): Promise<boolean> {
    let allow = false;
    try {
      allow = await this.d.review(
        {
          toolName: req.tool,
          actionClass: "execute",
          summary: this.redact(run.id, req.summary) ?? "",
          input: { detail: this.redact(run.id, req.command ?? req.detail ?? "") },
        },
        this.redact(run.id, this.prompts.get(run.id) ?? run.title) ?? "",
      );
    } catch (error) {
      logEvent("warn", "auto_review.error", { runId: run.id, ...errorFields(error) });
    }
    logEvent("info", "auto_review.decision", { runId: run.id, decision: allow ? "allow" : "ask" });
    return allow;
  }

  private async answerPermission(
    run: CodingRun,
    requestId: string,
    decision: PermissionDecision,
  ): Promise<"sent" | "had-answer" | "failed"> {
    try {
      const exec = await this.executorFor(run);
      if (!isCodingRunActive(this.get(run.id)?.status ?? "failed")) return "failed";
      await exec.input(run.id, { type: "permission", requestId, decision });
      return "sent";
    } catch (error) {
      // The Desktop takes one answer for each request: it already has one, for example from before a restart.
      if (error instanceof ExecutorError && error.code === "request_not_found") return "had-answer";
      logEvent("warn", "coding.permission_forward_failed", { runId: run.id, ...errorFields(error) });
      return "failed";
    }
  }

  async permission(runId: string, req: PermissionPrompt): Promise<void> {
    if (!this.claimSeq(runId, req.seq)) return;
    const run = this.get(runId)!;
    const { level: decided, actionClass } = this.decidePermission(run, req);
    const level = decided === "review" ? ((await this.review(run, req)) ? "allow" : "ask") : decided;
    // Stop can end the Run during the check.
    if (!isCodingRunActive(this.get(runId)!.status)) return;
    if (level !== "ask") {
      logEvent("info", "coding.permission_by_policy", { runId, decision: level });
      // Not awaited: the relay waits for this event before it can send the answer to the Desktop.
      void this.answerPermission(run, req.requestId, level);
      return;
    }
    const label = run.agent ? CODING_AGENT_LABELS[run.agent] : "Run";
    const text = req.command ?? req.detail;
    // An older Desktop app sends no `command`: a long text is cut, and other tools have more values.
    const complete =
      req.command !== undefined ||
      (req.tool === "Bash" &&
        req.detail !== undefined &&
        new TextEncoder().encode(req.detail).length < CUT_DETAIL_BYTES);
    const place: CodingPlace = {
      agent: run.agent,
      computer: run.computerName,
      folder: run.folder,
      actionFolder: req.folder ? placeFolder(req.folder) : null,
      branch: run.branch ? { kind: "name", name: run.branch } : { kind: "none" },
      account: run.authSource,
    };
    const background = run.mode === "scheduled";
    const approval = await this.d.approvals().create({
      botId: this.d.botId,
      threadId: run.threadId,
      // Its own id (not the turn's): answering it feeds the Coding Agent, it never resumes a turn.
      runId,
      toolName: "coding_agent",
      actionClass,
      summary: `${label}: ${this.redact(runId, req.summary)?.slice(0, 300) ?? ""}`,
      input: {
        runId,
        requestId: req.requestId,
        tool: req.tool,
        ...(text ? { detail: this.redact(runId, text) } : {}),
        ...(req.input ? { values: this.ledgers.get(runId)?.redactValue(req.input) ?? "[redacted]" } : {}),
        complete,
        place,
      },
      kind: "generic",
      background,
    });
    // A stop during Approval creation must not put a closed Run back into waiting.
    if (!isCodingRunActive(this.get(runId)?.status ?? "failed")) {
      for (const id of this.d.approvals().denyPendingForRun(runId, "stop"))
        this.d.broadcast("duckbot.approval-updated", { approvalId: id, status: "denied", runId });
      return;
    }
    this.d.db
      .insert(schema.codingPermissions)
      .values({ approvalId: approval.id, runId, requestId: req.requestId, answeredAt: null })
      .run();
    this.update(runId, { status: "waiting" });
    this.broadcastRun(runId);
    await this.d.onApproval(approval, background);
  }

  /** Approvals whose answer is not sent to the Coding Agent yet. */
  unsentApprovals(): string[] {
    return this.d.db
      .select({ id: schema.codingPermissions.approvalId })
      .from(schema.codingPermissions)
      .where(isNull(schema.codingPermissions.answeredAt))
      .all()
      .map((p) => p.id);
  }

  /**
   * An Approval was answered (any Surface). True when it belonged to a Coding Agent prompt.
   * `mustArrive`: throw when the Coding Agent did not get the answer, so the caller tries again.
   */
  async onApprovalResolved(
    approvalId: string,
    status: Approval["status"],
    mustArrive = status === "expired",
  ): Promise<boolean> {
    const perm = this.d.db
      .select()
      .from(schema.codingPermissions)
      .where(and(eq(schema.codingPermissions.approvalId, approvalId), isNull(schema.codingPermissions.answeredAt)))
      .get();
    if (!perm) return false;
    const run = this.get(perm.runId);
    const isActive = () => isCodingRunActive(this.get(perm.runId)?.status ?? "failed");
    let notRun: ApprovalClosedBy | null = null;
    if (!run || !isActive()) notRun = "ended";
    else {
      // One call only: Allow never means "allow for session".
      const sent = await this.answerPermission(run, perm.requestId, status === "approved" ? "allow" : "deny");
      // Tried again until the Coding Agent gets it or its Run ends.
      if (sent === "failed" && mustArrive && isActive()) throw new Error("The Coding Agent did not get the answer");
      if (sent === "failed") notRun = "ended";
      else if (status !== "approved") notRun = sent === "sent" ? "late" : "ended";
    }
    // The User approved, but the Coding Agent got Deny, or it is not known what it got: the card says so.
    if (notRun && this.d.approvals().markNotRun(approvalId, notRun))
      this.d.broadcast("duckbot.approval-updated", { approvalId, status: "approved", runId: perm.runId });
    // Saved after the answer: a restart before this line sends the answer again.
    this.d.db
      .update(schema.codingPermissions)
      .set({ answeredAt: this.d.now() })
      .where(eq(schema.codingPermissions.approvalId, approvalId))
      .run();
    // The Run can end while the answer is on its way.
    if (!run || !isActive()) return true;
    const open = this.d.db
      .select()
      .from(schema.codingPermissions)
      .where(and(eq(schema.codingPermissions.runId, run.id), isNull(schema.codingPermissions.answeredAt)))
      .all();
    if (open.length === 0) this.update(run.id, { status: "running" });
    this.broadcastRun(run.id);
    return true;
  }

  async done(runId: string, done: ExecutorDone): Promise<void> {
    const r = this.row(runId);
    if (r?.errorCode === STOP_UNCONFIRMED && Number.isInteger(done.exitCode)) {
      // A late exit confirms the stop. Keep the local result and discard late output.
      this.update(runId, { errorCode: null, exitCode: done.exitCode });
      return;
    }
    if (!r || !isCodingRunActive(r.status)) return;
    const requested = this.cancelling.get(runId);
    const status =
      requested && done.status !== "succeeded" ? (requested === "budget" ? "timed_out" : "cancelled") : done.status;
    this.finalize(runId, { ...done, status });
  }

  private finalize(runId: string, done: ExecutorDone, errorCode: string | null = null): void {
    // A local stop closes the Run even when the Computer does not answer.
    // A null executor means the Run never reached the Computer.
    if (
      !errorCode &&
      !Number.isInteger(done.exitCode) &&
      this.computerExecutors.get(runId) !== null &&
      this.row(runId)?.executor === "computer"
    ) {
      errorCode = STOP_UNCONFIRMED;
    }
    const timer = this.timers.get(runId);
    if (timer) clearTimeout(timer);
    this.timers.delete(runId);
    this.cancelling.delete(runId);
    const summary = done.summary ? this.redact(runId, done.summary, "summary")!.slice(0, 2000) : null;
    this.update(runId, {
      status: done.status,
      exitCode: done.exitCode ?? null,
      ...(done.branch ? { branch: done.branch } : {}),
      commitSha: done.commit ?? null,
      pullRequestUrl: done.pullRequestUrl ?? null,
      summary,
      errorCode: errorCode ?? (done.status === "failed" ? "failed" : null),
      endedAt: this.d.now(),
    });
    // Open Coding Agent prompts of this Run close (= Deny).
    const store = this.d.approvals();
    for (const id of store.denyPendingForRun(runId, done.status === "cancelled" ? "stop" : "ended"))
      this.d.broadcast("duckbot.approval-updated", { approvalId: id, status: "denied", runId });
    this.ledgers.delete(runId);
    this.prompts.delete(runId);
    this.computerExecutors.delete(runId);
    const run = this.get(runId)!;
    this.d.broadcast(CODING_EVENTS.run, { run });
    logEvent("info", "coding.run_ended", { botId: this.d.botId, runId, status: done.status });
    for (const resolve of this.waiters.get(runId) ?? []) resolve(run);
    this.waiters.delete(runId);
    void this.d.onEnded?.(run).catch(() => undefined);
  }

  /** Relay event from the Desktop (via `DesktopRelay` -> `BotAgent.codingRunEvent`). */
  async onRelayEvent(event: { name: string; desktopId: string; payload: unknown; synthetic?: boolean }): Promise<void> {
    const p = event.payload as Record<string, unknown>;
    const runId = String(p.runId ?? "");
    const r = this.row(runId);
    if (!r || r.desktopId !== event.desktopId) return;
    if (event.name === "session.event") {
      // Run metadata (`status` with `data` only: agent, auth, mode, branch, worktree) is already
      // on the Run record. Keep the seq, show nothing.
      if (typeof p.text !== "string" && typeof p.tool !== "string") {
        this.claimSeq(runId, Number(p.seq));
        return;
      }
      await this.output(runId, {
        seq: Number(p.seq),
        type: p.type as ExecutorOutput["type"],
        ...(typeof p.text === "string" ? { text: p.text } : {}),
        ...(typeof p.tool === "string" ? { tool: p.tool } : {}),
      });
    } else if (event.name === "session.permission") {
      await this.permission(runId, {
        seq: Number(p.seq),
        requestId: String(p.requestId),
        tool: String(p.tool ?? "tool"),
        summary: String(p.summary ?? ""),
        ...(typeof p.detail === "string" ? { detail: p.detail } : {}),
        ...(typeof p.command === "string" ? { command: p.command } : {}),
        ...(p.input && typeof p.input === "object" ? { input: p.input as Record<string, unknown> } : {}),
        ...(typeof p.folder === "string" ? { folder: p.folder } : {}),
        ...(p.contained === true ? { contained: true } : {}),
      });
    } else if (event.name === "session.done") {
      if (!event.synthetic) this.claimSeq(runId, Number(p.seq));
      await this.done(runId, {
        status: p.status as ExecutorDone["status"],
        ...(typeof p.exitCode === "number" ? { exitCode: p.exitCode } : {}),
        ...(typeof p.branch === "string" ? { branch: p.branch } : {}),
        ...(typeof p.commit === "string" ? { commit: p.commit } : {}),
        ...(typeof p.pullRequestUrl === "string" ? { pullRequestUrl: p.pullRequestUrl } : {}),
        ...(typeof p.summary === "string" ? { summary: p.summary } : {}),
      });
    }
  }

  // ---------------------------------------------------------------- wait, input, stop

  /** Resolve when the Run ends. Aborting the signal stops the Run (turn Stop). */
  waitFor(runId: string, signal?: AbortSignal): Promise<CodingRun> {
    const run = this.get(runId);
    if (!run || !isCodingRunActive(run.status)) return Promise.resolve(run!);
    return new Promise((resolve) => {
      this.waiters.set(runId, [...(this.waiters.get(runId) ?? []), resolve]);
      const stop = () => void this.cancel(runId, "user").catch(() => undefined);
      // A signal that is already aborted sends no event.
      if (signal?.aborted) stop();
      else signal?.addEventListener("abort", stop, { once: true });
    });
  }

  async sendMessage(runId: string, text: string): Promise<void> {
    const run = this.get(runId);
    if (!run || !isCodingRunActive(run.status)) throw new ExecutorError("session_not_found", "This Run is not active");
    await (await this.executorFor(run)).input(runId, { type: "message", text });
  }

  /**
   * Stop one Run (Run card Stop, turn Stop, budget, kill switch). The executor gets the cancel at
   * once; if no `done` arrives within the 5-second target (Desktop offline, Computer slow), the
   * Run is closed here as `cancelled` so every Surface shows it stopped.
   */
  async cancel(runId: string, reason: "user" | "pause_all" | "budget" | "revoked"): Promise<boolean> {
    return (await this.stopRun(runId, reason)) !== "inactive";
  }

  /** `unanswered`: the Run is closed here, but its computer did not confirm the stop. */
  private async stopRun(
    runId: string,
    reason: "user" | "pause_all" | "budget" | "revoked",
  ): Promise<"inactive" | "stopped" | "unanswered"> {
    const run = this.get(runId);
    if (!run || !isCodingRunActive(run.status)) return "inactive";
    this.cancelling.set(runId, reason);
    const stopNow = () => {
      const still = this.row(runId);
      if (still && isCodingRunActive(still.status)) {
        this.finalize(runId, { status: reason === "budget" ? "timed_out" : "cancelled", summary: "Stopped" });
      }
    };
    if (this.computerExecutors.get(runId) === null) {
      stopNow();
      return "stopped";
    }
    // The kill switch never waits on a slow executor: the Run is closed on the server side in
    // time even if the Desktop or the Computer does not answer.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<"late">((resolve) => {
      timer = setTimeout(() => resolve("late"), KILL_SWITCH_TARGET_MS - 1000);
    });
    const attempt = (async () => {
      try {
        await (await this.executorFor(run)).cancel(runId, reason);
        return "ok" as const;
      } catch (error) {
        logEvent("warn", "coding.cancel_failed", { runId, ...errorFields(error) });
        return "failed" as const;
      }
    })();
    const outcome = await Promise.race([attempt, deadline]);
    clearTimeout(timer);
    if (outcome !== "ok") {
      stopNow();
      return "unanswered";
    } else {
      // The executor accepted the cancel: its `done` normally arrives at once. Close it anyway
      // if it does not. The timer replaces the budget timer, so the end of the Run clears it.
      if (!isCodingRunActive(this.row(runId)?.status ?? "failed")) return "stopped";
      clearTimeout(this.timers.get(runId));
      this.timers.set(
        runId,
        setTimeout(() => {
          try {
            stopNow();
          } catch (error) {
            // For example, the storage closed because the Bot stopped.
            logEvent("warn", "coding.cancel_failed", { runId, ...errorFields(error) });
          }
        }, 1000),
      );
    }
    return "stopped";
  }

  /**
   * Delete Bot: stop every active Run. Unlike `cancelAll`, it throws when a Computer does not confirm
   * the stop, so the deletion tries again. The Computer itself ends a Run after its time budget. An
   * offline Desktop stops the Run when it connects again (`RelayCore`).
   */
  async stopAll(): Promise<void> {
    await Promise.all(
      this.active().map(async ({ id }) => {
        const row = this.row(id)!;
        if (
          row.executor === "computer" &&
          this.computerExecutors.get(id) !== null &&
          this.d.now() < row.startedAt + row.budgetSeconds * 1000
        ) {
          await (await this.executorFor(this.toRun(row))).cancel(id, "revoked");
        }
        await this.cancel(id, "revoked");
      }),
    );
  }

  /** Access has ended. Close every matching Run before asking any cloud process to stop. */
  removeComputer(id: string): Promise<void>[] {
    const stops: Promise<void>[] = [];
    for (const run of this.active()) {
      if (run.desktopId !== id && run.computerId !== id) continue;
      const executor = this.computerExecutors.get(run.id);
      this.finalize(
        run.id,
        { status: "cancelled", summary: "This computer was removed. Choose another computer." },
        "revoked",
      );
      if (executor)
        stops.push(
          executor.cancel(run.id, "revoked").catch(() => logEvent("warn", "coding.cancel_failed", { runId: run.id })),
        );
    }
    return stops;
  }

  hasActive(): boolean {
    return this.active().length > 0;
  }

  /** Kill switch for every active Run of this Bot, in parallel. `unanswered` has the names of the computers. */
  async cancelAll(reason: "pause_all" | "revoked" = "pause_all"): Promise<{ stopped: number; unanswered: string[] }> {
    this.stops += 1;
    const runs = this.active();
    const outcomes = await Promise.all(runs.map((r) => this.stopRun(r.id, reason)));
    const missed = runs.filter((_, i) => outcomes[i] === "unanswered");
    const name = (r: CodingRun) => r.computerName ?? (r.executor === "desktop" ? "A Desktop" : "A cloud computer");
    return { stopped: runs.length - missed.length, unanswered: [...new Set(missed.map(name))] };
  }

  /** Runs whose turn was stopped. */
  async cancelForTurn(turnRunId: string): Promise<void> {
    const runs = this.active().filter((r) => r.turnRunId === turnRunId);
    await Promise.all(runs.map((r) => this.cancel(r.id, "user")));
  }
}
