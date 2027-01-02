import {
  CHOOSE_ACCOUNT_TOOL,
  LOOP_GUARDS,
  SKILL_SCRIPT_TOOL,
  modelKey,
  modelMaxInput,
  providerModelId,
  providerOf,
  type ActionClass,
  type MessagePart,
  type ModelVendor,
  type CodingAgent,
  type ModelSlot,
  type ModelStop,
  type Policy,
  ModelVendor as ModelVendorSchema,
  type StandInModel,
  type TurnProblem,
  type WorkStep,
} from "@duckbot/domain";
import {
  chat,
  EventType,
  fromSpecTokenUsage,
  maxIterations,
  type AnyTextAdapter,
  type ChatMiddleware,
  type StreamChunk,
  type TokenUsage,
} from "@tanstack/ai";
import { errorFields, logEvent } from "../observability/log";
import { buildGatedTools, type GateDeps, type GateErrorCode } from "../permissions/policy-gate";
import { SecretLedger, toolOutputText } from "../permissions/redaction";
import { currentModelTool } from "../tools/builtin";
import type { HarnessTool, ToolRuntime } from "../tools/types";
import { AgentChat } from "./agent-chat";
import { gatewayRefused } from "./ai-gateway";
import { fileContent, type ChatFileStates, type ReadChatFile } from "./chat-files";
import { compactHistory, modelInputLimit, type CompactionRecord } from "./compact-history";
import {
  PartsBuilder,
  toModelMessages,
  toolResultPart,
  secretRequestIdOf,
  type HistoryMessage,
  type MessageOrigin,
} from "./messages";
import { failureFields } from "./model-failure";
import { isModelGone } from "./stopped-model";

/**
 * One Bot work turn: TanStack AI `chat()` over the persisted history (ADR 0002). Everything
 * platform-specific (storage, sockets, Vault, Model keys) is injected, so this module runs
 * unchanged in the `BotAgent` DO and in Node unit tests with `fakeText()` or the Echo Model.
 *
 * The turn owns: the Policy Gate and tools, steer injection before each Model call, loop and
 * time guards, Secret redaction, Worked Trace steps, interrupts (Approvals), and Backup Model
 * failover. The caller owns persistence and sockets.
 */

export interface TurnContext {
  userId: string;
  botId: string;
  threadId: string;
  runId: string;
  parentRunId?: string;
  botName: string;
  /** Background Run (Routine, Trigger, Heartbeat, Dreaming). */
  background?: boolean;
}

/** One Model the turn can call. `reasoning` is the vendor Effort value (omitted when unsupported). */
export interface TurnModel {
  adapter: AnyTextAdapter;
  vendor: ModelVendor | CodingAgent | "echo";
  modelId?: string;
  slot?: ModelSlot;
  /** The choice of the User (`StandInModel.instead`), when it is not available and this Model answers. */
  instead?: string;
  reasoning?: string;
  /** Vendor request fields for Effort that `reasoning` cannot give. */
  modelOptions?: Record<string, unknown>;
  /** When the vendor stops the Model, if Duck Bot knows it. It explains a failure, and never prevents a request. */
  stop?: ModelStop | null;
  /** The Model needs its signed thinking after a tool call: no Effort on an Approval continuation. */
  signedThinking?: boolean;
  /** Maximum input tokens from the Model catalog or vendor live list, or `null` when unknown. */
  maxInput?: number | null;
}

export interface TurnInterrupt {
  interruptId: string;
  toolCallId: string;
  toolName: string;
  input: unknown;
  actionClass: ActionClass;
  summary: string;
}

export interface ResumeItem {
  interruptId: string;
  status: "resolved" | "cancelled";
  payload?: { approved: boolean; editedArgs?: unknown };
}

export interface TurnDeps {
  readChatFile?: ReadChatFile;
  /** After each read of the files of one message: which files are missing or cut. */
  onChatFiles?: (states: ChatFileStates) => void;
  redactFile?: (value: string) => string;
  /** The Main Model or Background Model runs first. The Backup Model can take over before output starts. */
  models: [TurnModel, ...TurnModel[]];
  /** Persisted history, oldest first, including the new user message. */
  history: ReadonlyArray<HistoryMessage>;
  /** Called before each Model call with the persisted messages kept after compaction. */
  onVisibleMessages?: (visible: { minSeq?: number; ids: ReadonlySet<string> }) => void;
  systemPrompts: string[];
  sharedBotContext?: string;
  skillGuard?: { check: () => Promise<string | null> };
  abortController: AbortController;
  /** Send one chunk to the Surfaces (the caller redacts and mirrors). */
  emit: (chunk: StreamChunk) => void;
  /** Persist the assistant message of this turn (redacted parts). */
  persistAssistant: (message: { id: string; parts: MessagePart[]; runId: string }) => void | Promise<void>;
  /** Record token usage (never money). */
  recordUsage?: (usage: { vendor: string; inputTokens: number; outputTokens: number }) => void | Promise<void>;
  /** Tools for this turn and the Policy that gates them. */
  tools?: ReadonlyArray<HarnessTool>;
  policy?: Policy;
  /** Secret ledger of this turn (shared with tools and the caller's redaction). */
  ledger?: SecretLedger;
  resolveSecret?: ToolRuntime["resolveSecret"];
  fetch?: typeof fetch;
  /** Exactly-once Approval check (ApprovalStore.consume by toolCallId). */
  consumeApproval?: GateDeps["consumeApproval"];
  /** Auto-Review of one call (Background Model). Used only when the Policy has it on. */
  review?: GateDeps["review"];
  /** Approval continuation: resume items for TanStack AI and the interrupted run id. */
  resume?: { items: ResumeItem[]; pendingToolCallIds: ReadonlySet<string> };
  /** Steer: User messages sent during the turn, taken (and marked read) before each Model call. */
  takeSteer?: () => Array<{ id: string; text: string }>;
  /** Pause before a Model or tool call and before processing a stream chunk. */
  waitForBackup?: () => Promise<void>;
  /** Worked Trace step created or changed. */
  onStep?: (step: WorkStep) => void;
  /** Called with the redacted parts whenever they change in a way Surfaces should see (secret cards). */
  onSecretRequest?: (requestId: string) => void;
  /** Extra middleware (Memory component seam, tests). */
  middleware?: ChatMiddleware[];
  /** Saved compaction cut and persistence callback for this thread. */
  compaction?: {
    record: CompactionRecord | null;
    save?: (record: CompactionRecord) => void | Promise<void>;
    maxTokens?: (model: TurnModel) => number;
  };
  now?: () => number;
}

export interface TurnResult {
  status: "done" | "stopped" | "failed" | "waiting";
  assistantMessageId: string | null;
  durationMs: number;
  failedSteps: number;
  interrupts: TurnInterrupt[];
  usedBackup: boolean;
  /** The last failed attempt. The chat problem can refer to an earlier Model. */
  failureCode?: string;
  parts: MessagePart[];
  /** The Model key, the Model, or the server is the problem. With `usedBackup`, the turn can still be `done`. */
  problem?: TurnProblem;
}

/**
 * Errors that move the turn to the Backup Model: rate limits, overload, 5xx, network. `Connection error.` is the text of
 * the OpenAI and Anthropic SDKs for each failed connection.
 */
export function isFailoverError(message: string): boolean {
  return /\b(429|500|502|503|504|529)\b|rate.?limit|overloaded|capacity|temporarily|timeout|timed out|ECONN|network|fetch failed|connection error|unavailable/i.test(
    message,
  );
}

/** Model calls per turn. Time guards and the loop guard usually end a turn long before this. */
export const MAX_MODEL_CALLS = 25;

/** The Model of a thought signature, for the same Model in a later request. */
const signerOf = (model: TurnModel) =>
  model.modelId ? modelKey({ vendor: model.vendor as ModelVendor, model: model.modelId }) : undefined;

/** What has the key of this Model: see `providerOf`. */
export const turnProvider = (model: TurnModel) => providerOf({ vendor: model.vendor, model: model.modelId ?? "" });

const WRAP_UP_PROMPT = "Time is almost up for this turn. Stop calling tools soon and give the User a short summary.";

export async function runTurn(ctx: TurnContext, deps: TurnDeps): Promise<TurnResult> {
  const now = deps.now ?? Date.now;
  const started = now();
  const ledger = deps.ledger ?? new SecretLedger();
  const builder = new PartsBuilder();
  const steps = new Map<string, WorkStep>();
  const stepByCall = new Map<string, string>();
  let current = deps.models[0];
  const identity = currentModelTool(() => ({
    provider: current.vendor,
    model: current.modelId ? providerModelId({ vendor: current.vendor, model: current.modelId }) : null,
    slot: current.slot ?? null,
  }));
  const tools = [identity, ...(deps.tools ?? []).filter((t) => t.name !== identity.name)];
  const toolsByName = new Map(tools.map((t) => [t.name, t]));
  const interrupts: TurnInterrupt[] = [];
  let failed = false;
  let failureCode: string | undefined;
  let problem: TurnProblem | undefined;
  let usedBackup = false;
  let warned = false;
  let assistantId: string | null = null;
  logEvent("info", "turn.start", { botId: ctx.botId, runId: ctx.runId, threadId: ctx.threadId });

  const putStep = (step: WorkStep) => {
    steps.set(step.id, step);
    deps.onStep?.(step);
  };
  const newStep = (partial: Partial<WorkStep> & Pick<WorkStep, "kind" | "label" | "status">): WorkStep => {
    const step: WorkStep = {
      id: `step_${crypto.randomUUID()}`,
      runId: ctx.runId,
      toolCallId: null,
      toolName: null,
      actionClass: null,
      input: null,
      output: null,
      errorCode: null,
      approvalId: null,
      startedAt: new Date(now()).toISOString(),
      endedAt: null,
      ...partial,
    };
    putStep(step);
    return step;
  };
  const finishStep = (id: string, patch: Partial<WorkStep>) => {
    const step = steps.get(id);
    if (step) putStep({ ...step, endedAt: new Date(now()).toISOString(), ...patch });
  };

  /** For the Top Bar: which Model answers in place of the selected one. */
  const standIn = (model: TurnModel): string | null =>
    model.slot && model.modelId
      ? JSON.stringify({
          slot: model.slot,
          vendor: model.vendor,
          model: model.modelId,
          instead: model.instead ?? modelKey({ vendor: deps.models[0].vendor, model: deps.models[0].modelId ?? "" }),
        } satisfies StandInModel)
      : null;
  if (current.instead)
    newStep({
      kind: "notice",
      label: "Selected Model not available",
      status: "done",
      output: standIn(current),
      endedAt: new Date(now()).toISOString(),
    });

  // Tool calls an Approval continuation resumes: they have no TOOL_CALL_END in this run.
  const resumedCalls = new Map<string, { name: string; arguments: string }>();
  for (const m of deps.history) {
    for (const p of m.parts) {
      if (p.type === "tool-call" && deps.resume?.pendingToolCallIds.has(p.id)) {
        resumedCalls.set(p.id, { name: p.name, arguments: p.arguments });
      }
    }
  }

  let unavailableScript = false;
  let stopReason: string | null = null;
  const checkSkill = async () => {
    if (deps.waitForBackup) await deps.waitForBackup();
    const reason = await deps.skillGuard?.check();
    if (reason) {
      stopReason = reason;
      deps.abortController.abort();
      throw new Error("Skill stopped");
    }
  };
  const gateBlocks = new Map<string, GateErrorCode>();
  const gated = buildGatedTools({
    policy: deps.policy ?? {
      preset: "read-only",
      levels: {} as Policy["levels"],
      autoReview: false,
      executeScopes: [],
    },
    tools,
    runtime: {
      checkSkill,
      userId: ctx.userId,
      botId: ctx.botId,
      threadId: ctx.threadId,
      runId: ctx.runId,
      background: ctx.background === true,
      signal: deps.abortController.signal,
      ledger,
      resolveSecret: async (name, url) => {
        if (!deps.resolveSecret) throw new Error("Vault is not available");
        const value = await deps.resolveSecret(name, url);
        ledger.add(value);
        return value;
      },
      fetch: deps.fetch ?? ((input, init) => fetch(input, init)),
    },
    consumeApproval: deps.consumeApproval ?? (async () => false),
    ...(deps.review ? { review: deps.review } : {}),
    resumedCalls,
    startedAt: started,
    now,
    onBlocked: ({ toolCallId, code }) => gateBlocks.set(toolCallId, code),
  });

  // One file that cannot be read never stops the turn. Log no file name: it is User content.
  const readFile: ReadChatFile = async (file) => {
    let failure: Record<string, string> = { reason: "missing" };
    const data = await deps.readChatFile!(file).catch((error: unknown) => {
      failure = { reason: "error", ...errorFields(error) };
      return null;
    });
    if (!data) logEvent("warn", "attachment.read_failed", { botId: ctx.botId, runId: ctx.runId, ...failure });
    return data;
  };
  const expand = (text: string, unread = true) =>
    fileContent(
      text,
      unread && deps.readChatFile ? readFile : undefined,
      (t) => deps.redactFile?.(ledger.redact(t)) ?? ledger.redact(t),
      deps.onChatFiles,
    );
  const steerAndGuards: ChatMiddleware = {
    name: "duckbot-turn",
    onConfig: async (mctx, config) => {
      if (mctx.phase !== "beforeModel") return;
      await checkSkill();
      const elapsed = now() - started;
      const patch: {
        messages?: typeof config.messages;
        systemPrompts?: typeof config.systemPrompts;
        tools?: typeof config.tools;
      } = {};
      const steer = deps.takeSteer?.() ?? [];
      if (steer.length > 0) {
        patch.messages = [
          ...config.messages,
          ...(await Promise.all(steer.map(async (s) => ({ role: "user" as const, content: await expand(s.text) })))),
        ];
      }
      if (elapsed >= LOOP_GUARDS.warnAtMs && !warned) {
        warned = true;
        newStep({ kind: "notice", label: "Still working", status: "done", endedAt: new Date(now()).toISOString() });
      }
      if (elapsed >= LOOP_GUARDS.wrapUpAtMs && !config.systemPrompts.includes(WRAP_UP_PROMPT)) {
        patch.systemPrompts = [...config.systemPrompts, WRAP_UP_PROMPT];
      }
      if (elapsed >= LOOP_GUARDS.removeToolsAtMs && config.tools.length > 0) patch.tools = [];
      return Object.keys(patch).length > 0 ? patch : undefined;
    },
  };

  const countTokens = async (chunk: { usage?: unknown }, model: TurnModel) => {
    const raw = chunk.usage as Parameters<typeof fromSpecTokenUsage>[0] | TokenUsage | undefined;
    const usage = Array.isArray(raw) ? fromSpecTokenUsage(raw) : (raw as TokenUsage | undefined);
    if (usage)
      await deps.recordUsage?.({
        vendor: turnProvider(model),
        inputTokens: usage.promptTokens,
        outputTokens: usage.completionTokens,
      });
  };

  const handleChunk = async (chunk: StreamChunk, model: TurnModel) => {
    builder.add(chunk, signerOf(model));
    switch (chunk.type) {
      case EventType.TEXT_MESSAGE_START:
        assistantId ??= chunk.messageId;
        break;
      case EventType.TOOL_CALL_END: {
        const callPart = builder.parts.find((p) => p.type === "tool-call" && p.id === chunk.toolCallId);
        const tool = callPart?.type === "tool-call" ? toolsByName.get(callPart.name) : undefined;
        const input = (chunk as { input?: unknown }).input ?? {};
        let label = "Using a tool";
        try {
          label = tool ? tool.label(input as never) : "Using a tool";
        } catch {
          // keep the generic label
        }
        const step = newStep({
          kind: "tool",
          label: ledger.redact(label).slice(0, 200),
          status: "running",
          toolCallId: chunk.toolCallId,
          toolName: tool?.name ?? null,
          actionClass: tool?.actionClass ?? null,
          input: toolOutputText(input, ledger, 4000),
        });
        stepByCall.set(chunk.toolCallId, step.id);
        break;
      }
      case EventType.TOOL_CALL_RESULT: {
        const part = toolResultPart(chunk);
        const resumed = resumedCalls.get(part.toolCallId);
        if (!stepByCall.has(part.toolCallId) && resumed) {
          const tool = toolsByName.get(resumed.name);
          let input: unknown = {};
          try {
            input = JSON.parse(resumed.arguments || "{}");
          } catch {
            input = {};
          }
          let label = "Using a tool";
          try {
            label = tool ? tool.label(input as never) : label;
          } catch {
            // keep the generic label
          }
          const step = newStep({
            kind: "tool",
            label: ledger.redact(label).slice(0, 200),
            status: "running",
            toolCallId: part.toolCallId,
            toolName: tool?.name ?? resumed.name,
            actionClass: tool?.actionClass ?? null,
            input: toolOutputText(input, ledger, 4000),
          });
          stepByCall.set(part.toolCallId, step.id);
        }
        const stepId = stepByCall.get(part.toolCallId);
        const gate = gateBlocks.get(part.toolCallId);
        if (stepId) {
          const status: WorkStep["status"] =
            part.outcome === "denied" || gate === "policy_denied" || gate === "not_approved"
              ? "denied"
              : part.outcome === "cancelled"
                ? "stopped"
                : gate === "needs_approval" || gate === "account_chosen"
                  ? "done"
                  : gate === "account_refused" || part.state === "error"
                    ? "error"
                    : "done";
          finishStep(stepId, {
            status,
            output: part.content.slice(0, 4000),
            actionClass: gated.classOf(part.toolCallId) ?? steps.get(stepId)?.actionClass ?? null,
            errorCode: status === "error" ? (gate ?? "tool_error") : status === "denied" ? (gate ?? "denied") : null,
          });
        }
        const call = builder.parts.find((p) => p.type === "tool-call" && p.id === part.toolCallId) ?? resumed;
        if (call && "name" in call && call.name === SKILL_SCRIPT_TOOL && part.state === "error") {
          try {
            unavailableScript ||= JSON.parse(part.content)?.code === "no_executor";
          } catch {
            // A plain error message does not identify the executor.
          }
        }
        // Only `request_secret` can put a card in the chat.
        const asked = call !== undefined && "name" in call && call.name === "request_secret";
        const requestId = asked ? secretRequestIdOf(part.content) : undefined;
        if (requestId) {
          builder.addSecretRequest(requestId);
          deps.onSecretRequest?.(requestId);
        }
        break;
      }
      case EventType.RUN_FINISHED: {
        await countTokens(chunk, model);
        const outcome = (chunk as { outcome?: { type?: string; interrupts?: unknown[] } }).outcome;
        if (outcome?.type === "interrupt") {
          for (const raw of outcome.interrupts ?? []) {
            const i = raw as { id: string; toolCallId?: string; metadata?: { toolName?: string; input?: unknown } };
            if (!i.toolCallId || interrupts.some((x) => x.interruptId === i.id)) continue;
            const toolName = i.metadata?.toolName ?? "";
            const tool = toolsByName.get(toolName);
            const args = i.metadata?.input ?? {};
            const account = await tool?.account?.(args, i.toolCallId);
            if (tool && account?.kind === "ask") {
              // The question comes from the server. It keeps the class of the call, for its text.
              const { question } = account;
              const actionClass = (await tool.classify?.(args)) ?? tool.actionClass;
              interrupts.push({
                interruptId: i.id,
                toolCallId: i.toolCallId,
                toolName: CHOOSE_ACCOUNT_TOOL,
                input: ledger.redactValue(question),
                actionClass,
                summary: `Which ${question.app} should I use?`,
              });
              const stepId = stepByCall.get(i.toolCallId);
              if (stepId) finishStep(stepId, { status: "pending", endedAt: null, actionClass });
              continue;
            }
            const input = ledger.redactValue(tool?.approvalInput ? await tool.approvalInput(args) : args);
            const actionClass = tool?.classify
              ? ((await tool.classify(input as never)) ?? "destructive")
              : (tool?.actionClass ?? "destructive");
            let summary = `Use ${toolName}`;
            try {
              summary = tool?.summary?.(input as never) ?? tool?.label(input as never) ?? summary;
            } catch {
              // keep the generic summary
            }
            interrupts.push({
              interruptId: i.id,
              toolCallId: i.toolCallId,
              toolName,
              input,
              actionClass,
              summary: ledger.redact(summary).slice(0, 500),
            });
            const stepId = stepByCall.get(i.toolCallId);
            if (stepId) finishStep(stepId, { status: "pending", endedAt: null, actionClass });
          }
        }
        break;
      }
      default:
        break;
    }
  };

  for (let attempt = 0; attempt < deps.models.length; attempt += 1) {
    const model = deps.models[attempt]!;
    current = model;
    let errorMessage: string | null = null;
    let failure: ReturnType<typeof failureFields> | undefined;
    const effort = !(model.signedThinking && deps.resume);

    try {
      const origins: Array<MessageOrigin | null> = [];
      const modelIdKey = signerOf(model) ?? null;
      let modelMaxTokens: number;
      let knownLimit: boolean;
      if (deps.compaction?.maxTokens) {
        modelMaxTokens = deps.compaction.maxTokens(model);
        knownLimit = true;
      } else {
        let maxInput = model.maxInput;
        if (maxInput === undefined && model.modelId) {
          const vendor = ModelVendorSchema.safeParse(model.vendor).data;
          if (vendor) maxInput = modelMaxInput({ vendor, model: model.modelId });
        }
        modelMaxTokens = modelInputLimit(maxInput);
        knownLimit = typeof maxInput === "number" && Number.isSafeInteger(maxInput) && maxInput > 0;
      }
      const saved = deps.compaction?.record ?? null;
      // The history already starts at the saved cut, so a different Model keeps the cut but uses its own limit.
      const attemptRecord =
        saved?.overflow && saved.model && modelIdKey && saved.model !== modelIdKey
          ? { ...saved, overflow: false, overflowUntil: null }
          : saved;
      const messages = toModelMessages(deps.history, {
        pendingToolCallIds: deps.resume?.pendingToolCallIds ?? new Set(),
        model: signerOf(model),
        origins,
      });
      // The Bot did not answer the last User messages yet, so it reads the files of all of them.
      let unread = messages.map((m) => m.role).lastIndexOf("user");
      // The prompt of a Group or a Channel has all these messages and their files, also after a failed Run.
      while (!ctx.background && messages[unread - 1]?.role === "user") unread -= 1;
      for (const [i, m] of messages.entries())
        if (m.role === "user" && typeof m.content === "string" && m.content.includes("[duckbot-files:v1]"))
          m.content = await expand(m.content, i >= unread);
      // Add this after file expansion. The maker cannot supply file references or a User request.
      if (deps.sharedBotContext) messages.unshift({ role: "user", content: deps.sharedBotContext });
      const stream = chat({
        adapter: model.adapter,
        messages,
        systemPrompts: deps.systemPrompts,
        threadId: ctx.threadId,
        runId: ctx.runId,
        ...(ctx.parentRunId ? { parentRunId: ctx.parentRunId } : {}),
        ...(deps.resume ? { resume: deps.resume.items as never } : {}),
        ...(model.reasoning && effort ? { reasoning: model.reasoning as never } : {}),
        ...(model.modelOptions && effort ? { modelOptions: model.modelOptions as never } : {}),
        tools: gated.tools,
        agentLoopStrategy: maxIterations(MAX_MODEL_CALLS),
        middleware: [
          gated.middleware,
          steerAndGuards,
          ...(deps.middleware ?? []),
          // The last one, so it counts the messages that the others add. A Coding Agent has its own limit.
          ...(model.adapter instanceof AgentChat
            ? []
            : [
                compactHistory({
                  pinned: deps.sharedBotContext,
                  maxTokens: modelMaxTokens,
                  knownLimit,
                  modelKey: modelIdKey,
                  origins,
                  pendingToolCallIds: deps.resume?.pendingToolCallIds,
                  record: attemptRecord,
                  saveRecord: attempt === 0 ? deps.compaction?.save : undefined,
                  now,
                  onView: (firstSeq) => {
                    const kept = deps.history.filter((h) => h.seq !== undefined && h.seq >= (firstSeq ?? 0));
                    deps.onVisibleMessages?.({
                      ...(kept[0]?.seq !== undefined ? { minSeq: kept[0].seq } : {}),
                      ids: new Set(kept.flatMap((h) => (h.id ? [h.id] : []))),
                    });
                  },
                  onCompact: ({ before, after, messagesBefore, messagesAfter, reason }) =>
                    logEvent("info", "turn.compacted", {
                      botId: ctx.botId,
                      runId: ctx.runId,
                      threadId: ctx.threadId,
                      vendor: turnProvider(model),
                      ...(model.slot ? { slot: model.slot } : {}),
                      reason,
                      inputTokens: before,
                      outputTokens: after,
                      count: messagesBefore,
                      length: messagesAfter,
                    }),
                }),
              ]),
        ],
        abortController: deps.abortController,
        // The log of an adapter can have the text of a vendor or the input of a tool.
        debug: false,
      }) as AsyncIterable<StreamChunk>;

      for await (const chunk of stream) {
        if (deps.waitForBackup) await deps.waitForBackup();
        if (deps.abortController.signal.aborted) break;
        if (chunk.type === EventType.RUN_ERROR) {
          errorMessage = (chunk as { message?: string }).message ?? "Model error";
          failure = failureFields(chunk);
          // The User pays also for an answer that failed.
          await countTokens(chunk as { usage?: unknown }, model);
          continue;
        }
        // These events quote the removed messages. No Surface uses them.
        if (chunk.type === EventType.CUSTOM && chunk.name.startsWith("compaction:")) continue;
        await handleChunk(chunk, model);
        deps.emit(chunk);
      }
    } catch (error) {
      if (!deps.abortController.signal.aborted) {
        errorMessage = error instanceof Error ? error.message : String(error);
        logEvent("error", "turn.error", { botId: ctx.botId, runId: ctx.runId, ...errorFields(error) });
      }
    }
    if (errorMessage === null || deps.abortController.signal.aborted) break;

    const code = gatewayRefused(errorMessage)
      ? "model_server"
      : /\b401\b|invalid_api_key|API_KEY_INVALID|API key (?:not valid|expired)/i.test(errorMessage)
        ? "model_key_missing"
        : /\b(403|404)\b|model_not_found|permission denied/i.test(errorMessage)
          ? "model_access"
          : /\b429\b|rate limit/i.test(errorMessage)
            ? "model_rate_limit"
            : /\b400\b|unsupported|invalid.request/i.test(errorMessage)
              ? "model_request"
              : "model_error";
    logEvent("warn", "model.call_failed", { runId: ctx.runId, vendor: turnProvider(model), code, attempt, ...failure });
    const vendor = ModelVendorSchema.safeParse(model.vendor).data;
    const gone = code !== "model_server" && vendor !== undefined && isModelGone(errorMessage, model.stop);
    // The first Model without an answer is the one that the User must change.
    if (gone && model.modelId)
      problem ??= {
        code: "model_stopped",
        vendor,
        model: model.modelId,
        slot: model.slot ?? "main",
        day: model.stop?.stopped ? model.stop.day : null,
      };
    const canFailover =
      attempt + 1 < deps.models.length &&
      !builder.hasContent &&
      (gone || code === "model_server" || isFailoverError(errorMessage));
    if (canFailover) {
      usedBackup = true;
      logEvent("warn", "turn.failover", { botId: ctx.botId, runId: ctx.runId, slot: "backup" });
      newStep({
        kind: "failover",
        label: "Switched to Backup Model",
        status: "done",
        output: standIn(deps.models[attempt + 1]!),
        ...(gone ? { errorCode: "model_stopped" } : {}),
        endedAt: new Date(now()).toISOString(),
      });
      continue;
    }
    failed = true;
    failureCode = gone ? "model_stopped" : code;
    if (code === "model_server") problem ??= { code };
    // A Coding Agent has its own key, so there is no provider to open.
    if (code === "model_key_missing") problem ??= { code: "model_key", vendor: vendor ? turnProvider(model) : null };
    deps.emit({
      type: EventType.RUN_ERROR,
      runId: ctx.runId,
      threadId: ctx.threadId,
      message: "The Model call failed.",
      code,
      timestamp: now(),
    });
    break;
  }

  const stopped = deps.abortController.signal.aborted;
  for (const step of steps.values()) {
    if (step.status === "running")
      finishStep(step.id, { status: stopped ? "stopped" : "error", errorCode: stopped ? null : "interrupted" });
  }
  if (stopReason) {
    interrupts.length = 0;
    builder.parts.push({ type: "text", content: "Duck Bot stopped this Skill. " + stopReason });
  } else if (
    unavailableScript &&
    !stopped &&
    !interrupts.length &&
    !builder.text.includes("This Computer is unavailable")
  ) {
    builder.parts.push({ type: "text", content: "This Computer is unavailable. The Skill script did not run." });
  }
  const parts = ledger.redactValue(builder.parts);
  for (const i of interrupts) {
    // The caller adds the `approval` part with the ApprovalStore id after it creates the row.
    const c = parts.find((p) => p.type === "tool-call" && p.id === i.toolCallId);
    if (c && c.type === "tool-call") c.state = "approval-requested";
  }
  if (parts.length > 0) {
    assistantId ??= `msg_${ctx.runId}`;
    await deps.persistAssistant({ id: assistantId, parts, runId: ctx.runId });
  }
  const failedSteps = [...steps.values()].filter((s) => s.status === "error").length;
  const status: TurnResult["status"] = stopped
    ? "stopped"
    : failed
      ? "failed"
      : interrupts.length > 0
        ? "waiting"
        : "done";
  const durationMs = now() - started;
  logEvent("info", "turn.end", {
    botId: ctx.botId,
    runId: ctx.runId,
    status,
    durationMs,
    bytes: builder.text.length,
    count: failedSteps,
  });
  return {
    status,
    assistantMessageId: parts.length > 0 ? assistantId : null,
    durationMs,
    failedSteps,
    interrupts,
    usedBackup,
    ...(failureCode ? { failureCode } : {}),
    parts,
    ...(problem ? { problem } : {}),
  };
}

export function chiefOfStaffSystemPrompt(botName: string): string {
  return [
    `You are ${botName}, an always-on Bot in Duck Bot that works for one User.`,
    "Write short, calm, plain replies in the User's language.",
    "Never ask the User to paste a key, token, or password into chat. Call request_secret: Duck Bot shows a secure card.",
    "When asked which model you use, call get_current_model for this turn. Report its provider, model ID and slot in the User's language.",
    'For a short choice, use one fenced openui block with root = Question("Question text", ["First choice", "Second choice"]).',
    'Before a large job, propose steps in one fenced openui block with root = Plan("Title", ["First step", "Second step"]). Wait for a reply.',
    "A plan reply never replaces a required tool Approval. Never ask for Secret values in forms or choices.",
    "Never guess your model from past turns or search the web for your own identity.",
    "When a tool fails, say so plainly. Never hide a failed step.",
  ].join("\n");
}

export { toModelMessages } from "./messages";
