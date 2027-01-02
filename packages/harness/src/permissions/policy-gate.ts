import { canonicalJson, decide, LOOP_GUARDS, type ActionClass, type Policy, type PolicyLevel } from "@duckbot/domain";
import { EventType, toolDefinition, type ChatMiddleware, type Tool } from "@tanstack/ai";
import type { z } from "zod";
import { errorFields, logEvent } from "../observability/log";
import type { HarnessTool, ToolRuntime } from "../tools/types";
import { needsAutoReview, type ReviewAction } from "./auto-review";
import { toolOutputText } from "./redaction";

/**
 * Policy Gate (harness.md §5): runs around every tool call of a work turn.
 *
 * 1. Tool list: `deny` tools are not offered to the Model; `ask` tools get `needsApproval`, so
 *    TanStack AI interrupts the run and the harness creates an Approval in `ApprovalStore`.
 * 2. `onGuardToolCall` is the authority. It sees the final arguments (edited ones too) and:
 *    - re-checks the Policy level from server data (per-call class for `use_app_tool`);
 *    - requires `consumeApproval(toolCallId, args)` for every `ask` call, so one Approval runs
 *      exactly one call with exactly the approved input (`approvalInput`: the values on the card);
 *    - blocks the 6th identical consecutive call (loop guard) and every call after the
 *      remove-tools time limit.
 * 3. Auto-Review ("Double-check risky steps"): the Background Model checks each complete call that
 *    would run with no Approval. `ALLOW` runs it. Otherwise the tool gets `needsApproval` for this
 *    Model answer, so the call becomes a normal Approval. The guard runs only what was checked.
 *    A tool with `asksPerCall` uses the same path for each call that the Policy asks about.
 *    A tool with `account` (App tools) first needs one clear App Account. When it is not clear, the call
 *    becomes the question `Which account?`, also for a read. An answer selects the account and approves nothing:
 *    a call that the Policy asks about needs its own Approval after it.
 * 4. `onAfterToolCall` redacts Secret values (turn ledger) from results and error text and caps
 *    the size, before the result reaches the Model, the stream, storage, or logs.
 */

export type GateErrorCode =
  | "policy_denied"
  | "not_approved"
  | "loop_guard"
  | "time_limit"
  | "needs_approval"
  | "not_available"
  | "account_refused"
  | "account_chosen";

export interface GateDeps {
  policy: Policy;
  tools: ReadonlyArray<HarnessTool>;
  runtime: Omit<ToolRuntime, "toolCallId">;
  /**
   * Exactly-once: true only for an approved, unconsumed Approval of this call with this input.
   * `actionClass`: the class now. An Approval for a less strict class does not count.
   */
  consumeApproval: (toolCallId: string, input: unknown, actionClass?: ActionClass) => Promise<boolean>;
  /** Background Model check of one call (Auto-Review). Absent or false: the User answers. */
  review?: (action: ReviewAction) => Promise<boolean>;
  /** Calls (id to tool name) that this run continues after an Approval. */
  resumedCalls?: ReadonlyMap<string, { name: string }>;
  /** Turn start (epoch ms) and clock, for the time guards. */
  startedAt: number;
  now: () => number;
  /** Called when a gate blocks a call (Worked Trace step + log). */
  onBlocked?: (info: { toolCallId: string; toolName: string; code: GateErrorCode }) => void;
}

export interface GatedTools {
  tools: Tool[];
  middleware: ChatMiddleware;
  /** Level per tool name at turn start (for tests and the Worked Trace). */
  levels: ReadonlyMap<string, PolicyLevel>;
  /** Action Class actually used for a call (after `classify`). */
  classOf: (toolCallId: string) => ActionClass | undefined;
}

/** Static Policy level of a tool. `alwaysAsk` tools never resolve to `allow`. */
export function toolLevel(policy: Policy, tool: HarnessTool): PolicyLevel {
  const level = decide(policy, tool.actionClass);
  if (tool.alwaysAsk && level === "allow") return "ask";
  return level;
}

/** Dynamic tools check each call separately when at least one class is available. */
export function offeredByPolicy(policy: Policy, tool: HarnessTool) {
  return (
    toolLevel(policy, tool) !== "deny" ||
    (tool.classify !== undefined && Object.values(policy.levels).some((level) => level !== "deny"))
  );
}

type FixedCode = Exclude<GateErrorCode, "account_refused" | "account_chosen">;

function blockedResult(code: FixedCode): { error: string; code: GateErrorCode } {
  const messages: Record<FixedCode, string> = {
    policy_denied: "This action is not allowed by the Bot Policy.",
    not_approved: "This action needs an Approval that was not given.",
    loop_guard: "Stopped: the same call repeated too many times.",
    time_limit: "Stopped: this turn ran too long. Summarize what you have.",
    needs_approval: "This action needs an Approval. Call use_app_tool_with_approval with the same arguments.",
    not_available: "This tool is not available. Search again to see the tools that you can use.",
  };
  return { error: messages[code], code };
}

export function buildGatedTools(deps: GateDeps): GatedTools {
  const levels = new Map<string, PolicyLevel>();
  const byName = new Map<string, HarnessTool>();
  const tools: Tool[] = [];
  const classes = new Map<string, ActionClass>();
  /** Tools that ask only because one call goes to the User, until the next Model answer. */
  const askOnce = new Set<Tool>();
  /** Action Class and input that Auto-Review allowed, by call. */
  const reviewed = new Map<string, string>();
  /** Values that the User saw and approved, by call (tools with `approvalInput`). */
  const approved = new Map<string, unknown>();
  const resumed = deps.resumedCalls ?? new Map<string, { name: string }>();
  const resumedNames = new Set([...resumed.values()].map((c) => c.name));

  const classOf = async (tool: HarnessTool, args: unknown): Promise<ActionClass | null> =>
    tool.classify ? tool.classify(args) : tool.actionClass;
  /** App Account that the guard checked, by call. */
  const accounts = new Map<string, string>();
  const reviewKey = (actionClass: ActionClass, args: unknown, account?: string) =>
    `${actionClass}:${account ?? ""}:${canonicalJson(args)}`;

  /** True when the User approved this call. A tool with `approvalInput` then runs the values on the card. */
  const consume = async (tool: HarnessTool, toolCallId: string, args: unknown, actionClass?: ActionClass) => {
    // A failure here means that the target is gone: no Approval can match.
    const shown = tool.approvalInput ? await tool.approvalInput(args).catch(() => null) : args;
    const input = tool.approvalInput ? deps.runtime.ledger.redactValue(shown) : args;
    if (!(await deps.consumeApproval(toolCallId, input, actionClass))) return false;
    if (tool.approvalInput) approved.set(toolCallId, shown);
    return true;
  };

  const review = async (
    tool: HarnessTool,
    toolCallId: string,
    args: unknown,
    actionClass: ActionClass,
    account?: string,
  ): Promise<boolean> => {
    const ledger = deps.runtime.ledger;
    // With an account, the reviewer sees which one it is.
    const shown = account && tool.approvalInput ? await tool.approvalInput(args).catch(() => args) : args;
    const input = ledger.redactValue(shown ?? {});
    let allow = false;
    try {
      const summary = ledger.redact(tool.summary?.(input) ?? tool.label(input)).slice(0, 500);
      allow = (await deps.review?.({ toolName: tool.name, actionClass, summary, input })) === true;
    } catch (error) {
      logEvent("warn", "auto_review.error", { toolName: tool.name, ...errorFields(error) });
    }
    logEvent("info", "auto_review.decision", { toolName: tool.name, decision: allow ? "allow" : "ask" });
    if (allow) reviewed.set(toolCallId, reviewKey(actionClass, args, account));
    return allow;
  };

  for (const tool of deps.tools) {
    const level = toolLevel(deps.policy, tool);
    levels.set(tool.name, level);
    if (!offeredByPolicy(deps.policy, tool)) continue;
    byName.set(tool.name, tool);
    const def = toolDefinition({
      name: tool.name,
      description: tool.description,
      inputSchema: tool.inputSchema as never,
      // With `account`, `onChunk` decides it for each call: a call that must not run gets no card.
      needsApproval: level === "ask" && !tool.classify ? true : tool.alwaysAsk === true && !tool.account,
    });
    const serverTool = def.server(async (args: unknown, context?: { toolCallId?: string }) => {
      await deps.runtime.checkSkill?.();
      return tool.execute(approved.get(context?.toolCallId ?? "") ?? args, {
        ...deps.runtime,
        toolCallId: context?.toolCallId ?? "",
        actionClass: classes.get(context?.toolCallId ?? "") ?? tool.actionClass,
        approvedInput: approved.get(context?.toolCallId ?? ""),
        accountId: accounts.get(context?.toolCallId ?? ""),
      });
    }) as Tool;
    // The Approval of a resumed call only counts for a tool that asks.
    if (!serverTool.needsApproval && resumedNames.has(tool.name)) {
      serverTool.needsApproval = true;
      askOnce.add(serverTool);
    }
    tools.push(serverTool);
  }

  const streamed = new Map<string, { name: string; json: string }>();
  let lastSignature = "";
  let repeat = 0;

  const middleware: ChatMiddleware = {
    name: "duckbot-policy-gate",
    onConfig: (ctx) => {
      if (ctx.phase !== "beforeModel") return;
      for (const tool of askOnce) tool.needsApproval = false;
      askOnce.clear();
    },
    onChunk: async (_ctx, chunk) => {
      if (chunk.type === EventType.TOOL_CALL_START) {
        streamed.set(chunk.toolCallId, { name: chunk.toolCallName, json: "" });
        return;
      }
      if (chunk.type !== EventType.TOOL_CALL_ARGS && chunk.type !== EventType.TOOL_CALL_END) return;
      const call = streamed.get(chunk.toolCallId);
      if (!call) return;
      if (chunk.type === EventType.TOOL_CALL_ARGS) {
        call.json += chunk.delta;
        return;
      }
      const tool = byName.get(call.name);
      const serverTool = tools.find((t) => t.name === call.name);
      if (!tool || !serverTool || serverTool.needsApproval) return;
      let args = (chunk as { input?: unknown }).input;
      try {
        args ??= JSON.parse(call.json || "{}");
      } catch {
        return; // The call cannot run: its arguments are not JSON.
      }
      // The guard sees the checked input, with its default values. A review must be for the same input.
      if ("safeParseAsync" in tool.inputSchema) {
        const checked = await (tool.inputSchema as z.ZodType).safeParseAsync(args);
        if (checked.success) args = checked.data;
        else if (tool.account) return;
      }
      const actionClass = await classOf(tool, args);
      if (!actionClass) return;
      const level = decide(deps.policy, actionClass);
      const account = tool.account && level !== "deny" ? await tool.account(args, chunk.toolCallId) : null;
      if (account?.kind === "refuse" || (tool.account && level === "deny")) return;
      const asks =
        account?.kind === "ask" ||
        tool.alwaysAsk ||
        (await tool.requiresApproval?.(args)) ||
        (tool.asksPerCall && level === "ask");
      if (!asks) {
        if (!needsAutoReview(deps.policy, actionClass, tool)) return;
        if (await review(tool, chunk.toolCallId, args, actionClass, account?.id)) return;
      }
      serverTool.needsApproval = true;
      askOnce.add(serverTool);
    },
    onGuardToolCall: async (_ctx, { toolName, toolCallId, args }) => {
      const tool = byName.get(toolName);
      const block = (code: Exclude<GateErrorCode, "account_chosen">, text = "") => {
        logEvent("warn", "gate.blocked", { toolName, reason: code });
        deps.onBlocked?.({ toolCallId, toolName, code });
        return {
          type: "skip" as const,
          result: code === "account_refused" ? { error: text, code } : blockedResult(code),
          metadata: { duckbotGate: code },
        };
      };
      if (!tool) return block("policy_denied");

      if (deps.now() - deps.startedAt >= LOOP_GUARDS.removeToolsAtMs) return block("time_limit");

      const signature = `${toolName}:${canonicalJson(args)}`;
      repeat = signature === lastSignature ? repeat + 1 : 1;
      lastSignature = signature;
      if (repeat > LOOP_GUARDS.maxIdenticalCalls) return block("loop_guard");

      const actionClass = await classOf(tool, args);
      if (!actionClass) return block("not_available");
      classes.set(toolCallId, actionClass);
      let level = decide(deps.policy, actionClass);
      if (level === "allow" && (tool.alwaysAsk || (await tool.requiresApproval?.(args)))) level = "ask";
      if (level === "deny") return block("policy_denied");
      const account = tool.account ? await tool.account(args, toolCallId) : null;
      if (account && account.kind !== "use")
        return block(
          "account_refused",
          account.kind === "refuse"
            ? account.text
            : "It is not clear which account this call uses. Nothing ran. Ask the User. Never choose one yourself.",
        );
      if (account?.chosenNow && (level === "ask" || needsAutoReview(deps.policy, actionClass, tool))) {
        logEvent("info", "gate.account_chosen", { toolName });
        deps.onBlocked?.({ toolCallId, toolName, code: "account_chosen" });
        const { app, label } = account.chosenNow;
        const result = {
          account: account.id,
          name: label,
          note: `The User selected this ${app} account. Nothing ran yet. Call the tool again now with the same arguments and this account. When its policy is \`ask\`, the User approves that call.`,
        };
        return { type: "skip" as const, result, metadata: { duckbotGate: "account_chosen" } };
      }
      if (account) accounts.set(toolCallId, account.id);
      if (level === "ask") {
        // A per-call `ask` on a tool without `needsApproval` cannot have an Approval yet.
        const hasApprovalPath =
          tool.alwaysAsk === true ||
          !!tool.requiresApproval ||
          tool.asksPerCall === true ||
          (!tool.classify && toolLevel(deps.policy, tool) === "ask");
        if (!hasApprovalPath) return block("needs_approval");
        if (!(await consume(tool, toolCallId, args, actionClass))) return block("not_approved");
      } else if (needsAutoReview(deps.policy, actionClass, tool)) {
        const ok = resumed.has(toolCallId)
          ? await consume(tool, toolCallId, args, actionClass)
          : reviewed.get(toolCallId) === reviewKey(actionClass, args, account?.id) ||
            (await review(tool, toolCallId, args, actionClass, account?.id));
        if (!ok) return block("not_approved");
      } else if (resumed.has(toolCallId) && !account?.chosenNow) {
        // The Policy allows it now, so the answer does not decide. The store must still know that it runs.
        // The User saw one account on the card: with a change of it, nothing runs.
        if (!(await consume(tool, toolCallId, args)) && (account || tool.requiresApproval))
          return block("not_approved");
      }
      return undefined;
    },
    onAfterToolCall: (_ctx, info) => {
      const ledger = deps.runtime.ledger;
      if (info.ok) {
        const text = toolOutputText(info.result, ledger);
        let result: unknown = text;
        try {
          result = JSON.parse(text);
        } catch {
          // keep the capped text
        }
        return { type: "replaceResult", result };
      }
      const message =
        info.error instanceof Error
          ? info.error.message
          : typeof info.error === "string"
            ? info.error
            : JSON.stringify(info.error ?? "Tool failed");
      return { type: "replaceResult", result: { error: toolOutputText(message, ledger, 2000) } };
    },
  };

  return { tools, middleware, levels, classOf: (id) => classes.get(id) };
}
