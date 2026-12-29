import {
  accountQuestion,
  APP_APPROVAL_TOOL,
  APP_TOOL,
  appName,
  approvalAccount,
  MCP_RUN_TOOL,
  namedAccounts,
  toolkitOfSlug,
  type AccountPause,
  type MessagePart,
  type RunRecord,
} from "@duckbot/domain";
import type { BotApp, BotAppAccount } from "../apps/composio";
import type { Proactivity } from "../proactivity/engine";

/** One Turn of a Run: its Approvals as they are saved, and the parts of its answer. */
interface SavedTurn {
  approvals: Array<{
    toolCallId: string | null;
    toolName: string;
    input: string;
    status: string;
    closedBy: string | null;
  }>;
  parts: ReadonlyArray<MessagePart>;
}
interface Bot {
  botId: string;
  engine: Pick<Proactivity, "listRoutines" | "listTriggers" | "runs">;
  turnsOf: (runId: string) => SavedTurn[];
}

/** How many of its last Runs show which account a Routine uses. */
const LAST_RUNS = 20;

/**
 * The active Routines and Triggers of a Bot that need one App Account (#235). The dialog and `Disconnect` both use it,
 * so they always have the same rule:
 *
 * - A Trigger of the account.
 * - A Routine whose instructions name the account. When they name only another one, it does not need this one.
 * - A Routine that used the account in one of its last Runs.
 * - A Routine whose instructions name the App, when this Bot can use no other account of it.
 *
 * `found`: the accounts that the Bot can use. A Bot that cannot use this one has no such Routine.
 */
export function accountPauses(
  { botId, engine, turnsOf }: Bot,
  { app, accountId, found }: { app: string; accountId: string; found: BotApp | null },
): AccountPause[] {
  const account = found?.accounts.find((a) => a.id === accountId);
  const routines = engine.listRoutines().filter((r) => {
    if (r.status !== "active" || !found || !account) return false;
    const named = namedAccounts(r.prompt, found.app, found.accounts);
    if (named.length > 0) return named.includes(accountId);
    if (found.accounts.length === 1 && namesApp(r.prompt, found.app)) return true;
    return engine
      .runs({ routineId: r.id, limit: LAST_RUNS })
      .some((run) => usedAccount(run, turnsOf(run.id), app, account));
  });
  const triggers = engine.listTriggers().filter((t) => t.status === "active" && t.accountId === accountId);
  return [
    ...routines.map(({ id, title }) => ({ kind: "routine" as const, id, botId, title })),
    ...triggers.map((t) => ({ kind: "trigger" as const, id: t.id, botId, title: t.title || appName(t.app) })),
  ];
}

/**
 * A Composio call without a saved account counts, because it can be this one. The name of an MCP tool always says
 * which account it is.
 */
function usedAccount(run: RunRecord, turns: SavedTurn[], app: string, account: BotAppAccount): boolean {
  const used = new Set<string>();
  const ofTool = account.path === "mcp" ? account.id : undefined;
  const isCall = (toolName: string, input: unknown) =>
    ofTool ? isServerCall(toolName, input, account) : isAppCall(toolName, input, app);
  let isUnknown = false;
  const add = (id: unknown) => {
    if (typeof id === "string") used.add(id);
    else isUnknown = true;
  };
  for (const { approvals, parts } of turns) {
    const asked = new Set<string | null>();
    for (const { toolCallId, toolName, input: json, status, closedBy } of approvals) {
      const input = JSON.parse(json) as unknown;
      const question = accountQuestion({ toolName, input });
      if (question?.toolkit !== app && !isCall(toolName, input)) continue;
      asked.add(toolCallId);
      if (status === "approved" && !closedBy) add(question ? question.account : (approvalAccount(input)?.id ?? ofTool));
    }
    for (const part of parts) {
      if (part.type !== "tool-call" || asked.has(part.id)) continue;
      const input = jsonObject(part.arguments);
      if (isCall(part.name, input)) add(ofTool ?? input["account"]);
    }
  }
  return used.has(account.id) || (isUnknown && Date.parse(run.startedAt) >= (account.createdAt ?? 0));
}

/** The name of the App as a word of its own, for example "Sum up my Gmail". An address is not the App. */
function namesApp(text: string, app: string): boolean {
  const name = app.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
  return new RegExp(`(?<![\\p{L}\\p{N}@.])${name}(?![\\p{L}\\p{N}@]|\\.[\\p{L}\\p{N}])`, "iu").test(text);
}

/** A call of a Composio tool of this App. */
function isAppCall(toolName: string, input: unknown, app: string): boolean {
  if (toolName !== APP_TOOL && toolName !== APP_APPROVAL_TOOL) return false;
  const slug = (input as { slug?: unknown } | null)?.slug;
  return typeof slug === "string" && toolkitOfSlug(slug, [app]) === app;
}

/** A call of a tool of this MCP account. Before #198, the tool had its own name in place of `use_mcp_tool`. */
function isServerCall(toolName: string, input: unknown, { toolPrefix }: BotAppAccount): boolean {
  const tool = toolName === MCP_RUN_TOOL ? (input as { tool?: unknown } | null)?.tool : toolName;
  return typeof tool === "string" && toolPrefix !== undefined && tool.startsWith(`mcp_${toolPrefix}_`);
}

/** The arguments of a call can be cut or empty when the Run stopped. */
function jsonObject(text: string): Record<string, unknown> {
  try {
    const value = JSON.parse(text) as unknown;
    return value !== null && typeof value === "object" ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}
