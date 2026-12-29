import { describe, expect, it } from "vite-plus/test";
import type { BotApp, BotAppAccount } from "../apps/composio";
import { accountOfCall, accountProblem, approvedAccount, type AppAccountPort } from "./app-accounts";

const account = (id: string, path: BotAppAccount["path"], values: Partial<BotAppAccount> = {}): BotAppAccount => ({
  id,
  path,
  name: null,
  identity: null,
  status: "connected",
  connectedAt: 1,
  ...values,
});
/** Notion with an account through Composio and one through its MCP server. */
const both: BotApp = {
  toolkit: "notion",
  app: "Notion",
  accounts: [account("acc_c", "composio", { name: "Work" }), account("acc_m", "mcp")],
};
const port = (found: BotApp | null, values: Partial<AppAccountPort> = {}): AppAccountPort => ({
  find: async (target) => found && { ...found, ...("serverId" in target ? { serverAccount: "acc_m" } : {}) },
  answered: () => null,
  chosen: () => [],
  request: () => "",
  ...values,
});
const composio = { target: { slug: "NOTION_FETCH_PAGE" }, path: "composio" } as const;
const mcp = { target: { serverId: "mcp_1" }, path: "mcp" } as const;

describe("An App with a Composio account and an MCP account", () => {
  it("asks for a call through each path", async () => {
    for (const call of [composio, mcp])
      expect(await accountOfCall(port(both), call, "c1")).toMatchObject({
        kind: "ask",
        question: {
          app: "Notion",
          accounts: [
            { id: "acc_c", name: "Work" },
            { id: "acc_m", name: null },
          ],
        },
      });
  });

  it("runs only through the path of the selected account", async () => {
    const chosen = (id: string) => port(both, { chosen: () => [id] });
    expect(await accountOfCall(chosen("acc_c"), composio, "c1")).toEqual({ kind: "use", id: "acc_c" });
    expect(await accountOfCall(chosen("acc_m"), mcp, "c1")).toEqual({ kind: "use", id: "acc_m" });
    expect(await accountOfCall(chosen("acc_m"), composio, "c1")).toMatchObject({
      kind: "refuse",
      text: expect.stringContaining("find_mcp_tools"),
    });
    expect(await accountOfCall(chosen("acc_c"), mcp, "c1")).toMatchObject({
      kind: "refuse",
      text: expect.stringContaining("find_app_tools"),
    });
  });

  it("an MCP call never moves to another MCP account of the App (#238)", async () => {
    const found = { ...both, accounts: [account("acc_m", "mcp"), account("acc_n", "mcp", { name: "Home" })] };
    // The tool belongs to `acc_m`.
    const refusal = { kind: "refuse", text: expect.stringContaining("find_mcp_tools") };
    // The User selected the other account before. A request can need both, so the Bot asks for this one.
    const chosen = (...ids: string[]) => port(found, { chosen: () => ids });
    expect(await accountOfCall(chosen("acc_n"), mcp, "c1")).toMatchObject({
      kind: "ask",
      question: { proposed: "acc_m" },
    });
    expect(await accountOfCall(chosen("acc_n", "acc_m"), mcp, "c1")).toEqual({ kind: "use", id: "acc_m" });
    const answered = () => ({ account: "acc_n", question: true });
    expect(await accountOfCall(port(found, { answered }), mcp, "c1")).toMatchObject(refusal);
    expect(await accountOfCall(port(found, { request: () => "In Home" }), mcp, "c1")).toMatchObject({ kind: "ask" });
  });

  it("a custom MCP server has no account, and an App without an account does not run", async () => {
    expect(await accountOfCall(port(null), mcp, "c1")).toBeNull();
    expect(await approvedAccount(port(null), mcp)).toBeNull();
    expect(await accountOfCall(port(null), composio, "c1")).toMatchObject({ kind: "refuse" });
  });
});

describe("Which account?", () => {
  const same = { identity: "team@example.com" };
  const gmail = (...accounts: BotAppAccount[]): BotApp => ({ toolkit: "gmail", app: "Gmail", accounts });
  const call = { target: { slug: "GMAIL_SEND_EMAIL" }, path: "composio", named: "acc_1" } as const;

  it("the request must name one account only, and an answer on the card is stronger", async () => {
    const found = gmail(account("acc_1", "composio", { name: "Work" }), account("acc_2", "composio", { name: "Home" }));
    const decide = (request: string, chosen: string[] = []) =>
      accountOfCall(port(found, { request: () => request, chosen: () => chosen }), call, "c1");
    expect(await decide("From Work")).toEqual({ kind: "use", id: "acc_1" });
    expect(await decide("From Work or Home")).toMatchObject({ kind: "ask", question: { proposed: "acc_1" } });
    expect(await decide("From Home")).toMatchObject({ kind: "ask" });
    expect(await decide("From Work", ["acc_2"])).toMatchObject({ kind: "ask" });
  });

  it("the last account needs one answer after the selected one went away, and not two", async () => {
    const last = gmail(account("acc_1", "composio"));
    const chosen = (...ids: string[]) => accountOfCall(port(last, { chosen: () => ids }), call, "c1");
    expect(await chosen("acc_gone")).toMatchObject({ kind: "ask" });
    expect(await chosen("acc_gone", "acc_1")).toEqual({ kind: "use", id: "acc_1" });
  });

  it("nothing runs when the check fails or the sign-in expired", async () => {
    const failed = port(null, {
      find: async () => {
        throw new Error("No answer");
      },
    });
    expect(await accountOfCall(failed, call, "c1")).toMatchObject({ kind: "refuse" });
    const expired = gmail(account("acc_1", "composio", { status: "needs-sign-in" }));
    expect(await accountOfCall(port(expired), call, "c1")).toMatchObject({
      kind: "refuse",
      signIn: { toolkit: "gmail" },
    });
  });

  it("without an address, a new sign-in changes the account of an Approval", async () => {
    const saved = await approvedAccount(port(gmail(account("acc_1", "composio"))), call);
    expect(await accountProblem(port(gmail(account("acc_1", "composio"))), call, saved)).toBeNull();
    const again = port(gmail(account("acc_1", "composio", { connectedAt: 2 })));
    expect(await accountProblem(again, call, saved)).toContain("changed");
    // With the same address, it is the same account.
    const known = await approvedAccount(port(gmail(account("acc_1", "composio", same))), call);
    const signedIn = port(gmail(account("acc_1", "composio", { ...same, connectedAt: 2 })));
    expect(await accountProblem(signedIn, call, known)).toBeNull();
  });

  it("with an address, a new sign-in to an MCP account also changes the account of an Approval (#238)", async () => {
    const at = (connectedAt: number) =>
      port({ ...both, accounts: [account("acc_m", "mcp", { identity: "work@example.com", connectedAt })] });
    const saved = await approvedAccount(at(1), mcp);
    expect(await accountProblem(at(1), mcp, saved)).toBeNull();
    // The same person can select another workspace on the page of the vendor.
    expect(await accountProblem(at(2), mcp, saved)).toContain("changed");
  });
});
