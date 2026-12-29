import {
  approvalAccount,
  appAccountLabel,
  canonicalJson,
  namedAccounts,
  type AccountQuestion,
  type CallAppAccount,
} from "@duckbot/domain";
import type { AppTarget, BotApp, BotAppAccount } from "../apps/composio";
import { errorFields, logEvent } from "../observability/log";

/**
 * Which App Account does a call use? (M35, #233). The server decides it for each call, from the saved accounts:
 *
 * - One account for this Bot: this one.
 * - More accounts: only the one that the User approved for this call, selected on the card in this Run, or the only one
 *   that the request names. The Model can only repeat that decision. Else the call becomes the question `Which account?`.
 * - An account that is gone, or off for this Bot: nothing runs. Another account never takes its place.
 *
 * Every decision uses the ID of the account. Names and addresses are untrusted text, only to show and to compare
 * with the words of the User.
 */

/** Which accounts there are, and what the User said about them in this Run. */
export interface AppAccountPort {
  find(target: AppTarget): Promise<BotApp | null>;
  /** The saved answer of the User to this call: an account from the question, or an Approval with its account. */
  answered(toolCallId: string): { account: string; question: boolean } | null;
  /** The accounts of this App that the User selected in this Run. */
  chosen(toolkit: string): ReadonlyArray<string>;
  /** The words of the User that this Run answers. Empty when a text comes from somewhere else. */
  request(): string;
}

export type CallAccount =
  /** `chosenNow`: the User answered the question for this call. They did not approve the call itself. */
  | { kind: "use"; id: string; chosenNow?: { app: string; label: string } }
  | { kind: "ask"; question: AccountQuestion }
  | { kind: "refuse"; text: string; signIn?: { toolkit: string; name: string } };

export interface AccountCall {
  target: AppTarget;
  path: BotAppAccount["path"];
  /** The account ID from the Model. */
  named?: string | undefined;
}

const labelOf = (found: BotApp, account: BotAppAccount) => appAccountLabel(account, found.app);

const goneText = (app: string) =>
  `The ${app} account of this call is not available for this Bot any more. Nothing ran. Do not use another account without a new request of the User.`;

const wrongToolText = (found: BotApp, account: BotAppAccount) =>
  `This tool cannot use the ${found.app} account that the User wants (${JSON.stringify(labelOf(found, account))}). Nothing ran. Find a tool for that account with ${account.path === "mcp" ? "find_mcp_tools" : "find_app_tools"}.`;

const askUser = (found: BotApp, proposed: string | undefined): CallAccount => ({
  kind: "ask",
  question: {
    toolkit: found.toolkit,
    app: found.app,
    accounts: found.accounts.map(({ id, name, identity, path }) => ({ id, name, identity, path })),
    ...(proposed === undefined ? {} : { proposed }),
  },
});

/** Null: the call has no App Account, for example a custom MCP server. */
export async function accountOfCall(
  port: AppAccountPort,
  call: AccountCall,
  toolCallId: string,
): Promise<CallAccount | null> {
  let found: BotApp | null;
  try {
    found = await port.find(call.target);
  } catch (error) {
    logEvent("warn", "apps.account_check_failed", errorFields(error));
    return { kind: "refuse", text: "Duck Bot could not check the account of this call. Nothing ran." };
  }
  if (!found)
    return "slug" in call.target
      ? { kind: "refuse", text: "This App is not connected for this Bot. Nothing ran." }
      : null;
  const { accounts, app, toolkit } = found;
  const byId = (id: string | undefined) => accounts.find((a) => a.id === id);
  const use = (account: BotAppAccount, chosenNow = false): CallAccount => {
    // An MCP tool runs on its own server, so an answer for another account cannot move its call there.
    if (account.path !== call.path || (found.serverAccount && account.id !== found.serverAccount))
      return { kind: "refuse", text: wrongToolText(found, account) };
    // An MCP call says itself that its sign-in ended.
    if (account.status === "needs-sign-in" && call.path === "composio")
      return {
        kind: "refuse",
        text: `The sign-in of ${app} expired. The User must reconnect ${app}.`,
        signIn: { toolkit, name: app },
      };
    return {
      kind: "use",
      id: account.id,
      ...(chosenNow ? { chosenNow: { app, label: labelOf(found, account) } } : {}),
    };
  };

  const answer = port.answered(toolCallId);
  if (answer) {
    const account = byId(answer.account);
    return account ? use(account, answer.question) : { kind: "refuse", text: goneText(app) };
  }
  // The server of an MCP tool is one account, so the call already names it.
  const named = call.named ?? found.serverAccount;
  if (named !== undefined && !byId(named)) return { kind: "refuse", text: goneText(app) };
  const chosen = port.chosen(toolkit);
  const only = accounts.length === 1 ? accounts[0]! : null;
  const ask = () => askUser(found, named);
  // The User selected an account that is gone now: the last one does not replace it.
  if (only) return chosen.length > 0 && !chosen.includes(only.id) ? ask() : use(only);
  // The answer on the card is stronger than each word in the request.
  if (chosen.length > 0) {
    const selected = chosen.length === 1 ? byId(chosen[0]) : undefined;
    if (named !== undefined && chosen.includes(named)) return use(byId(named)!);
    // The tool of a second MCP account is a clear choice of this account, as `named` is for Composio.
    const isOther = found.serverAccount !== undefined && selected?.path === "mcp";
    // The Model gave no account, or it took the tool of the other connection.
    return selected && call.named === undefined && !isOther ? use(selected) : ask();
  }
  const inRequest = namedAccounts(port.request(), app, accounts);
  return named !== undefined && inRequest.length === 1 && inRequest[0] === named ? use(byId(named)!) : ask();
}

/** A Trigger comes from Composio, so an account of an MCP server never counts for it. */
export const triggerAccounts = (found: BotApp | null): BotApp | null => {
  const accounts = found?.accounts.filter((a) => a.path === "composio") ?? [];
  return found && accounts.length > 0 ? { ...found, accounts } : null;
};

/** What the Approval stores about its account. `accountOf` is null when the account is not there. */
export async function approvedAccount(
  port: Pick<AppAccountPort, "find" | "chosen">,
  call: AccountCall,
): Promise<{ account: string | null; accountOf: CallAppAccount | null } | null> {
  const none = { account: call.named ?? null, accountOf: null };
  const found = await port.find(call.target).catch(() => undefined);
  // The Approval then has no account, so nothing can run.
  if (found === undefined) return none;
  if (!found) return "slug" in call.target ? none : null;
  const { accounts, app } = found;
  const chosen = port.chosen(found.toolkit);
  const id =
    call.named ??
    found.serverAccount ??
    (accounts.length === 1 ? accounts[0]!.id : chosen.length === 1 ? chosen[0] : undefined);
  const account = accounts.find((a) => a.id === id && a.path === call.path);
  if (!account) return { account: id ?? null, accountOf: null };
  const { name, identity, connectedAt } = account;
  return {
    account: account.id,
    accountOf: {
      app,
      name,
      identity,
      // The address does not show which workspace an MCP sign-in is for, so a new sign-in is not certain.
      ...((identity === null || call.path === "mcp") && connectedAt !== null ? { signedInAt: connectedAt } : {}),
    },
  };
}

/**
 * Why the User cannot approve this call now, or null. It is a check for a clear message: the Policy Gate
 * compares the same values again before the call runs.
 */
export async function accountProblem(
  port: Pick<AppAccountPort, "find">,
  call: AccountCall,
  input: unknown,
): Promise<string | null> {
  const saved = approvalAccount(input);
  if (!saved) return "This request does not say which account it uses. Deny it, then ask the Bot again.";
  const found = await port.find(call.target);
  const account = found?.accounts.find((a) => a.id === saved.id && a.path === call.path);
  if (account?.status === "needs-sign-in")
    return `This ${saved.app} account needs a new sign-in. Sign in, then approve again.`;
  const now = await approvedAccount({ find: port.find.bind(port), chosen: () => [] }, { ...call, named: saved.id });
  const { id: _id, ...accountOf } = saved;
  return account && canonicalJson(now?.accountOf) === canonicalJson(accountOf)
    ? null
    : `This ${saved.app} account changed or is off for this Bot, so nothing can run. Deny the request, then ask the Bot again.`;
}

/** The accounts of one App for the Model. The text comes from the User and the vendor. */
export const accountsForModel = (found: BotApp) =>
  found.accounts.map((a) => ({
    account: a.id,
    name: labelOf(found, a),
    ...(a.identity && a.name ? { signedInAs: a.identity } : {}),
    ...(a.path === "mcp" ? { tools: "find_mcp_tools" } : {}),
    ...(a.status === "connected" ? {} : { status: "needs a new sign-in" }),
  }));
