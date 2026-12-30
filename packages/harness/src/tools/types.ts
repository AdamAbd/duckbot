import type { ActionClass, ToolSource } from "@duckbot/domain";
import type { z } from "zod";
import type { SecretLedger } from "../permissions/redaction";
import type { CallAccount } from "./app-accounts";

/**
 * A harness tool. Every tool declares an Action Class (harness.md §5). The Policy Gate reads the
 * class from here (server data), never from the Model. `classify` lets one tool pick the class
 * per call from server data (for example `use_app_tool` from the stored App tool class).
 */
export interface HarnessTool<I = any> {
  name: string;
  description: string;
  source: ToolSource;
  /** Zod schema (built-in tools) or JSON Schema (MCP tools, validated by the server). */
  inputSchema: z.ZodType<I> | Record<string, unknown>;
  actionClass: ActionClass;
  /**
   * Per-call class from server data. Must never trust Model text for the class. `null`: the input
   * names nothing that this Bot can use, so nothing runs.
   */
  classify?: (input: I) => ActionClass | null | Promise<ActionClass | null>;
  /** Plain sentence for the Worked Trace, for example `Checking Gmail`. */
  label: (input: I) => string;
  /** Short plain summary for the Approval card. Never Secret values. */
  summary?: (input: I) => string;
  /** Force an Approval for every call (for example `use_app_tool_with_approval`). */
  alwaysAsk?: boolean;
  /** A server check can require the User even when the Policy allows this call. */
  requiresApproval?: (input: I) => Promise<boolean>;
  /** With `classify`: a call whose class has the level `ask` becomes an Approval of this same tool. */
  asksPerCall?: boolean;
  /**
   * The full values that the User must see before the call runs. The Approval stores this value and
   * its hash. The Policy Gate computes it again after the answer: when it is different, nothing
   * runs. `execute` then gets this value. For the same server data, it must return the same value.
   */
  approvalInput?: (input: I) => Promise<unknown>;
  /**
   * App tools: the App Account of this call, from server data. `ask`: the call becomes the question
   * `Which account?`. `refuse`: nothing runs. A card shows only when another call of the same answer asks. Null: the call has no App Account.
   */
  account?: (input: I, toolCallId: string) => Promise<CallAccount | null>;
  /** The call is the chat message of the User itself (Coding Agent as Main Model): no Auto-Review. */
  userMessage?: boolean;
  execute: (input: I, ctx: ToolRuntime) => Promise<unknown>;
}

/** What a tool gets at run time. Secret values only reach a tool through `resolveSecret`. */
export interface ToolRuntime {
  userId: string;
  botId: string;
  threadId: string;
  runId: string;
  toolCallId: string;
  /** The Action Class that the Policy Gate used for this call. */
  actionClass?: ActionClass;
  /** The App Account that the Policy Gate checked for this call. The call uses only this one. */
  accountId?: string;
  /** Only the Policy Gate can supply values from a consumed Approval. */
  approvedInput?: unknown;
  /** Background Run (Routine, Trigger, Heartbeat, Dreaming): Approvals go to Desk. */
  background: boolean;
  signal: AbortSignal;
  /** Check again after a Computer wakes and before the executor starts. */
  checkSkill?: () => Promise<void>;
  ledger: SecretLedger;
  /**
   * Plaintext of one Secret for one outbound URL (binding-checked by Vault). The value is added
   * to the turn ledger, so every later output is redacted. Never return it to the Model.
   */
  resolveSecret: (name: string, url: string) => Promise<string>;
  /** Fetch for outbound tool HTTP (tests inject a fake). */
  fetch: typeof fetch;
}

/** Context a tool provider gets when the harness builds the tool list for one turn. */
export interface ToolProviderContext {
  userId: string;
  botId: string;
  background: boolean;
}

/** A source of tools (built-ins, Apps, MCP, dev tools, and the Memory component's tools). */
export type ToolProvider = (ctx: ToolProviderContext) => HarnessTool[] | Promise<HarnessTool[]>;
