import {
  CODING_AGENT_LABELS,
  claudeCommand,
  codexCommand,
  CodingAgent,
  CodingExecutor,
  MAX_CODING_TASK_CHARS,
  SKILL_SCRIPT_TOOL,
  TERMINAL_TOOL,
  type ClaudeOptions,
  type CodexOptions,
  type CodingRun,
} from "@duckbot/domain";
import { z } from "zod";
import type { HarnessTool, ToolRuntime } from "../tools/types";
import { ExecutorError } from "./executors";
import type { CodingRunManager, StartInput } from "./manager";

/**
 * Computer and Coding Agent tools (harness.md §1 priorities 4 and 5). All use Action Class
 * `execute` (never `read`), and run only on a Desktop or Computer. A Coding Agent works in its
 * own git worktree, and the Bot gets back the branch, commit, and summary.
 */

const CodingAgentInput = z.object({
  desktopId: z.string().optional(),
  /** The cloud Computer of the Model Slot. */
  computerId: z.string().optional(),
  readOnly: z.boolean().optional(),
  projectTask: z.string().optional(),
  agent: CodingAgent.describe("claude-code, codex, agy, or opencode"),
  task: z.string().min(1).max(MAX_CODING_TASK_CHARS).describe("The full task for the Coding Agent, in plain words"),
  folder: z.string().max(1024).optional().describe("Project folder (Desktop: an allowed folder)"),
  where: CodingExecutor.optional().describe("desktop or computer. Leave empty to choose automatically"),
});

const TerminalInput = z.object({
  command: z.string().min(1).max(4000).describe("Shell command to run on the Computer"),
  folder: z.string().max(200).optional().describe("Folder inside the Bot's working directory"),
});

const SkillScriptInput = z.object({
  skill: z.string().min(1).max(64).describe("Skill slug"),
  script: z.string().min(1).max(300).describe("Script path inside the Skill, for example scripts/collect.sh"),
});

/** Per-turn context the Bot gives these tools (scheduled Routine execution target). */
export interface CodingToolContext {
  manager: () => CodingRunManager;
  chatAgent?: CodingAgent;
  claude?: ClaudeOptions;
  codex?: CodexOptions;
  desktopId?: string;
  /** The cloud Computer of the Model Slot. */
  computerId?: string;
  target?: CodingExecutor;
  budgetSeconds?: number;
  /** Execution target of a background Run (Routine), by turn run id. */
  runExecution: (turnRunId: string) => { executor?: "desktop" | "computer"; routineId?: string } | null;
  /** Only an upload has a version that must be on the Approval. */
  uploadVersion: (slug: string) => Promise<string | null>;
  /** Reject an upload if its version differs from the approved version. */
  skillScript: (slug: string, path: string, approvedVersion?: string) => Promise<string | null>;
}

function runResult(run: CodingRun, output: string) {
  return {
    runId: run.id,
    status: run.status,
    where: run.executor,
    ...(run.branch ? { branch: run.branch } : {}),
    ...(run.commit ? { commit: run.commit } : {}),
    ...(run.pullRequestUrl ? { pullRequestUrl: run.pullRequestUrl } : {}),
    ...(run.summary ? { summary: run.summary } : {}),
    ...(output ? { output } : {}),
  };
}

async function runAndWait(ctx: CodingToolContext, input: StartInput, runtime: ToolRuntime) {
  const manager = ctx.manager();
  try {
    const started = await manager.start({
      ...input,
      checkSkill: runtime.checkSkill,
      ...(runtime.signal ? { signal: runtime.signal } : {}),
    });
    const run = await manager.waitFor(started.id, runtime.signal);
    const tail = manager
      .outputOf(run.id)
      .filter((o) => o.type === "text" || o.type === "stderr")
      .map((o) => o.text ?? "")
      .join("\n")
      .slice(-4000);
    const reply =
      input.agent && input.agent === ctx.chatAgent && input.mode === "interactive"
        ? manager
            .outputOf(run.id)
            .filter((o) => o.type === "text")
            .map((o) => o.text)
            .join("")
            .slice(-10000)
        : "";
    return runResult(run, input.kind === "coding-agent" ? reply : tail);
  } catch (error) {
    if (error instanceof ExecutorError) return { error: error.message, code: error.code };
    throw error;
  }
}

export function codingTools(ctx: CodingToolContext): HarnessTool[] {
  const base = (runtime: ToolRuntime) => {
    const exec = ctx.runExecution(runtime.runId);
    return {
      mode: runtime.background ? ("scheduled" as const) : ("interactive" as const),
      turnRunId: runtime.runId,
      threadId: runtime.threadId,
      toolCallId: runtime.toolCallId,
      routineId: exec?.routineId ?? null,
      executor: exec?.executor,
    };
  };
  /** The Run of one `coding_agent` call. Its Approval and its start both use this. */
  const agentRun = (
    i: z.infer<typeof CodingAgentInput>,
    where: CodingExecutor | undefined,
  ): Omit<StartInput, "mode"> => ({
    kind: "coding-agent",
    privateChat: true,
    readOnly: i.readOnly,
    projectTask: i.projectTask,
    pinnedFolder: !!i.desktopId,
    agent: i.agent,
    desktopId: ctx.desktopId,
    computerId: ctx.computerId,
    ...(i.agent === "codex" && ctx.codex ? codexCommand(ctx.codex) : {}),
    ...(i.agent === "claude-code" && ctx.claude ? claudeCommand(ctx.claude) : {}),
    prompt: i.task,
    ...(where ? { executor: where } : {}),
    ...(where === "desktop" &&
    i.agent !== "opencode" &&
    (i.agent !== "claude-code" || ctx.claude?.desktopAuth === "local_login")
      ? { auth: "local_login" as const }
      : {}),
    ...(ctx.budgetSeconds ? { budgetSeconds: ctx.budgetSeconds } : {}),
    ...(i.folder ? { projectDir: i.folder } : {}),
    // Keep the selected Computer for this chat.
    allowFallback: false,
  });
  const tools: Array<HarnessTool<any>> = [
    {
      name: "coding_agent",
      // Only `AgentChat` calls it, with the message of the User. The Coding Agent's own steps are checked.
      userMessage: true,
      description:
        "Delegate a coding task to a Coding Agent (Claude Code, Codex, or Antigravity) on the User's Desktop or Computer. It works in its own git worktree and returns a branch. Use it for code changes, never for chat.",
      source: "builtin",
      inputSchema: CodingAgentInput,
      actionClass: "execute",
      label: (i: z.infer<typeof CodingAgentInput>) => `Running ${CODING_AGENT_LABELS[i.agent] ?? "a Coding Agent"}`,
      summary: (i: z.infer<typeof CodingAgentInput>) =>
        `${CODING_AGENT_LABELS[i.agent] ?? "Coding Agent"}: ${i.task.split("\n")[0]!.slice(0, 160)}`,
      // The computer, folder, branch, and account come from the server. If one changes before the
      // answer, the Policy Gate runs nothing.
      approvalInput: async (i: z.infer<typeof CodingAgentInput>) => ({
        ...i,
        place: await ctx.manager().placeOf({ ...agentRun(i, ctx.target ?? i.where), mode: "interactive" }),
      }),
      execute: async (i: z.infer<typeof CodingAgentInput>, runtime: ToolRuntime) => {
        const b = base(runtime);
        const where = b.executor ?? ctx.target ?? i.where;
        if (runtime.background || ctx.chatAgent !== i.agent)
          return { error: "Choose this Coding Agent as the Main model for direct chat.", code: "auth_not_allowed" };
        // Two computers can have the same name, so the Approval of one is never for the other one.
        if ((i.desktopId && (where !== "desktop" || i.desktopId !== ctx.desktopId)) || i.computerId !== ctx.computerId)
          return { error: "The selected Computer changed. Choose the project again." };
        return runAndWait(
          ctx,
          {
            ...agentRun(i, where),
            mode: b.mode,
            turnRunId: b.turnRunId,
            threadId: b.threadId,
            toolCallId: b.toolCallId,
            routineId: b.routineId,
          },
          runtime,
        );
      },
    },
    {
      name: TERMINAL_TOOL,
      description: "Run one shell command on the User's Computer (cloud machine) and get its output.",
      source: "builtin",
      inputSchema: TerminalInput,
      actionClass: "execute",
      label: () => "Running a command",
      summary: (i: z.infer<typeof TerminalInput>) => `Run: ${i.command.slice(0, 160)}`,
      execute: async (i: z.infer<typeof TerminalInput>, runtime: ToolRuntime) => {
        const b = base(runtime);
        return runAndWait(
          ctx,
          {
            kind: "terminal",
            agent: null,
            prompt: i.command,
            mode: b.mode,
            turnRunId: b.turnRunId,
            threadId: b.threadId,
            toolCallId: b.toolCallId,
            routineId: b.routineId,
            executor: "computer",
            ...(i.folder ? { projectDir: i.folder } : {}),
          },
          runtime,
        );
      },
    },
    {
      name: SKILL_SCRIPT_TOOL,
      description: "Run a script from an installed Skill on the User's Computer.",
      source: "skill",
      inputSchema: SkillScriptInput,
      requiresApproval: async ({ skill }: z.infer<typeof SkillScriptInput>) => !!(await ctx.uploadVersion(skill)),
      approvalInput: async ({ skill, script }: z.infer<typeof SkillScriptInput>) => {
        const version = await ctx.uploadVersion(skill);
        return version ? { skill, script, version } : { skill, script };
      },
      actionClass: "execute",
      label: (i: z.infer<typeof SkillScriptInput>) => `Running /${i.skill}`,
      summary: (i: z.infer<typeof SkillScriptInput>) => `Run ${i.script} from /${i.skill}`,
      execute: async (i: z.infer<typeof SkillScriptInput>, runtime: ToolRuntime) => {
        const approved = runtime.approvedInput as { version?: string } | undefined;
        const content = await ctx.skillScript(i.skill, i.script, approved?.version);
        if (content === null) return { error: "This Skill has no such script", code: "not_found" };
        const b = base(runtime);
        return runAndWait(
          ctx,
          {
            kind: "skill-script",
            agent: null,
            prompt: `/${i.skill} ${i.script}`,
            mode: b.mode,
            turnRunId: b.turnRunId,
            threadId: b.threadId,
            toolCallId: b.toolCallId,
            routineId: b.routineId,
            executor: "computer",
            file: { path: i.script, content },
          },
          runtime,
        );
      },
    },
  ];
  return tools;
}
