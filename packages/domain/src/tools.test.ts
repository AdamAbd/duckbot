import { describe, expect, it } from "vite-plus/test";
import { classifyAppTool, knownAppToolClass, toolkitOfSlug } from "./app-tool-class";
import { appsOfUser } from "./app-connection";
import {
  NO_ACCOUNTS,
  VendorEntry,
  accountsOnForBot,
  allAppAccounts,
  appStateOfBot,
  isAppOff,
  isAppOnForBot,
  isMcpServerOn,
  namedAccounts,
  skillVersion,
  type AppAccount,
  type AppConnection,
  type McpServerInfo,
} from "./tools";

describe("classifyAppTool (EG-02)", () => {
  it.each([
    "TRELLO_CREATE_LIST",
    "GITHUB_UPDATE_CHECK_RUN",
    "SPOTIFY_ADD_ITEMS_TO_LIST",
    "GMAIL_MARK_AS_READ",
    "GOOGLESHEETS_FIND_REPLACE",
  ])("%s is a write, also with a read-only tag", (slug) => {
    const toolkit = slug.split("_")[0]!.toLowerCase();
    expect(classifyAppTool(slug, [], toolkit)).toBe("write");
    expect(classifyAppTool(slug, ["readOnlyHint"], toolkit)).toBe("write");
  });

  it.each([
    ["GITHUB_GET_LABEL", "read"],
    ["GITHUB_GET_A_WORKFLOW_RUN", "read"],
    ["CLOUDFLARE_EXECUTE_D1_QUERY", "destructive"],
    ["GMAIL_LIST_DRAFTS", "read"],
    ["GMAIL_FETCH_EMAILS", "read"],
    ["SLACK_SET_STATUS", "write"],
    ["GMAIL_DRAFT_FROM_LIST", "write"],
    ["GMAIL_SEND_EMAIL", "send"],
    ["GMAIL_DELETE_LIST", "destructive"],
    ["STRIPE_REFUND_CHARGE", "spend"],
    ["ACME_FROBNICATE", "destructive"],
  ])("%s is %s", (slug, actionClass) => {
    expect(classifyAppTool(slug, [], slug.split("_")[0]!.toLowerCase())).toBe(actionClass);
  });

  it.each([
    ["stripe", "STRIPE_DELETEV1_SUBSCRIPTIONS_LIST_SUBSCRIPTIONS", "destructive"], // "Cancel subscription"
    ["googlebigquery", "GOOGLEBIGQUERY_APPROVE_QUERY_TEMPLATE", null], // "Approve Query Template"
    ["googlebigquery", "GOOGLEBIGQUERY_QUERY", null],
    ["cloudflare", "CLOUDFLARE_QUERY_ANALYTICS_SQL", null],
    ["twitter", "TWITTER_UNFOLLOW_LIST", null],
    ["zoho_fsm", "ZOHO_FSM_CHECK_IN_USER", null],
    ["posthog", "POSTHOG_LIST_AND_MANAGE_PROJECT_FEATURE_FLAGS", null],
    ["hlr_lookup", "HLR_LOOKUP_PAUSE_BATCH", null],
    ["acme", "ACME_FROBNICATE_GET_LIST", null],
    ["kore_ai", "KORE_AI_SEARCH_AI_INGEST_DATA", null],
    ["googlecalendar", "GOOGLECALENDAR_CALENDAR_LIST_WATCH", null],
    ["monday", "MONDAY_GET_MUTATION_COMPLEXITY", null],
    ["exa", "EXA_BATCH_SEARCH_MONITORS", null],
  ])("%s: %s is no read (#187)", (toolkit, slug, actionClass) => {
    expect(knownAppToolClass(slug, [], toolkit)).toBe(actionClass);
    expect(classifyAppTool(slug, [], toolkit)).toBe("destructive");
  });

  it.each([
    ["github", "GITHUB_LIST_ISSUES"],
    ["github", "GITHUB_ACTIONS_GET_ORG_ACTIONS_POLICIES"],
    ["googlecalendar", "GOOGLECALENDAR_EVENTS_LIST"],
    ["googlecalendar", "GOOGLECALENDAR_FREE_BUSY_QUERY"],
    ["notion", "NOTION_QUERY_DATABASE"],
    ["ring_central", "RING_CENTRAL_RINGEX_LIST_CALL_QUEUES"],
    ["era_context_mcp", "ERA_CONTEXT_MCP_ACCOUNTS__CHECK_ACCOUNT_BALANCE"],
    ["imagekit_io", "IMAGEKIT_IO_LIST_AND_SEARCH_ASSETS"],
  ])("%s: %s stays a read (#187)", (toolkit, slug) => {
    expect(classifyAppTool(slug, [], toolkit)).toBe("read");
  });

  it("needs a tag or the App for a read, because the name of an App can have a read verb", () => {
    expect(classifyAppTool("GMAIL_FETCH_EMAILS")).toBe("destructive");
    expect(toolkitOfSlug("HLR_LOOKUP_PAUSE_BATCH", ["hlr", "hlr_lookup", "gmail"])).toBe("hlr_lookup");
    expect(toolkitOfSlug("GMAILER_GET", ["gmail"])).toBeUndefined();
    expect(classifyAppTool("ACME_FROBNICATE", ["readOnlyHint"])).toBe("read");
  });
});

describe("skillVersion", () => {
  it.each([
    ["---\nname: a\nversion: 1.3\n---\nText", "1.3"],
    ['---\nname: a\nmetadata:\n  version: "v2.0.1"\n---', "2.0.1"],
    ["---\nname: a\n---\nversion: 9", null],
    ["---\nversion: <b>x</b>\n---", null],
    ["version: 1", null],
  ])("reads only the frontmatter: %j", (text, version) => expect(skillVersion(text)).toBe(version));
});

it("reads a vendor without a problem, and one with a code that this version does not know", () => {
  const vendor = {
    vendor: "openai",
    label: "OpenAI",
    baseUrl: null,
    models: [],
    hasKey: true,
    keyHint: null,
    usedBySlots: [],
    createdAt: "2026-12-28T00:00:00.000Z",
  };
  expect(VendorEntry.parse(vendor).problem).toBeUndefined();
  const problem = { code: "limit_reached", at: "2026-12-28T00:00:00.000Z" };
  expect(VendorEntry.parse({ ...vendor, problem }).problem).toEqual(problem);
  expect(VendorEntry.parse({ ...vendor, problem: { ...problem, code: "new_code" } }).problem).toBeNull();
});

describe("appStateOfBot", () => {
  const at = "2026-12-29T00:00:00.000Z";
  const account = (id: string, over: Partial<AppAccount> = {}): AppAccount => ({
    id,
    name: null,
    identity: null,
    status: "connected",
    onForBots: false,
    connectedAt: at,
    updatedAt: at,
    ...over,
  });
  const app = (...accounts: AppAccount[]): AppConnection => ({
    toolkit: "gmail",
    name: "Gmail",
    status: "connected",
    accountLabel: "a@example.com",
    connectedAt: at,
    updatedAt: at,
    accounts,
  });
  const first = account("a", { onForBots: true });
  const expired = account("a", { onForBots: true, status: "needs-sign-in" });
  it.each([
    ["the first account is on", app(first, account("b")), {}, "connected"],
    ["only a new account is there", app(account("b")), {}, "off"],
    ["the User turned the new account on", app(account("b")), { b: true }, "connected"],
    ["the User turned the first account off", app(first), { a: false }, "off"],
    ["the account of the Bot expired, and the other one is off", app(expired, account("b")), {}, "not-connected"],
    ["each account expired", app(expired), {}, "not-connected"],
    ["a server sends no list of accounts", app(), {}, "connected"],
  ] as const)("%s", (_name, connection, appAccountChoices, state) =>
    expect(appStateOfBot(connection, { disabledApps: [], appAccountChoices })).toBe(state),
  );

  it("is off for a Bot that has the App off", () =>
    expect(appStateOfBot(app(first), { disabledApps: ["gmail"], appAccountChoices: { a: true } })).toBe("off"));

  it("keeps each account and server off for a copy, also a new one, until the User turns it on", () => {
    const copy = { disabledApps: [], disabledMcpServers: [], appAccountChoices: NO_ACCOUNTS };
    expect(appStateOfBot(app(first, account("b")), copy)).toBe("off");
    expect(isAppOnForBot(app(first), copy)).toBe(false);
    expect(isMcpServerOn({ id: "mcp_1" }, copy)).toBe(false);
    const allowed = { ...copy, appAccountChoices: { ...NO_ACCOUNTS, a: true, mcp_1: true } };
    expect(appStateOfBot(app(first), allowed)).toBe("connected");
    expect(appStateOfBot(app(account("b", { onForBots: true })), allowed)).toBe("off");
    expect([isMcpServerOn({ id: "mcp_1" }, allowed), isMcpServerOn({ id: "mcp_2" }, allowed)]).toEqual([true, false]);
    expect(isMcpServerOn({ id: "mcp_1" }, { ...allowed, disabledMcpServers: ["mcp_1"] })).toBe(false);
  });

  it("follows the accounts of the Bot, not the first account of the App", () => {
    const connection = { ...app(expired, account("b")), status: "needs-sign-in" as const };
    expect(isAppOnForBot(connection, { disabledApps: [] })).toBe(true);
    expect(isAppOnForBot(connection, { disabledApps: [], appAccountChoices: { a: false } })).toBe(false);
    const second = { disabledApps: [], appAccountChoices: { a: false, b: true } };
    expect(isAppOnForBot(connection, second)).toBe(true);
    expect(appStateOfBot(connection, second)).toBe("connected");
  });

  it("reads the account of a server that sends no list", () =>
    expect(allAppAccounts(app())).toMatchObject([{ id: "", identity: "a@example.com", onForBots: true }]));
});

describe("An App with accounts through Composio and MCP (#238)", () => {
  const at = "2026-12-29T00:00:00.000Z";
  const server = (id: string, onForBots: boolean, values: Partial<McpServerInfo> = {}): McpServerInfo => ({
    ...{ id, name: "Notion", url: "https://mcp.example.com", app: "notion", status: "connected", authSecretName: null },
    account: { id: `acc_${id}`, name: null, identity: null, onForBots, connectedAt: at },
    ...{ tools: [], createdAt: at, updatedAt: at },
    ...values,
  });
  const composio: AppConnection = {
    ...{ toolkit: "notion", name: "Notion", status: "connected", accountLabel: null, connectedAt: at, updatedAt: at },
    accounts: [
      {
        id: "acc_c",
        name: "Work",
        identity: null,
        status: "connected",
        onForBots: true,
        connectedAt: at,
        updatedAt: at,
      },
    ],
  };
  const settings = { disabledApps: [], disabledMcpServers: [], appAccountChoices: {} };
  const on = (app: AppConnection, bot: object) => accountsOnForBot(app, { ...settings, ...bot }).map((a) => a.id);

  it("is one App with all accounts, and a custom MCP server is no App", () => {
    const custom = server("mcp_3", true, { app: null });
    const linear = server("mcp_2", true, { app: "linear", name: "Linear", status: "needs-sign-in" });
    const apps = appsOfUser([composio], [server("mcp_1", false), linear, custom]);
    expect(apps.map((a) => [a.toolkit, a.status, a.accounts.map((x) => x.id)])).toEqual([
      ["notion", "connected", ["acc_c", "acc_mcp_1"]],
      ["linear", "needs-sign-in", ["acc_mcp_2"]],
    ]);
    // A server from before #238.
    expect(appsOfUser([], [server("mcp_1", true, { account: undefined })])[0]!.accounts).toMatchObject([
      { server: "mcp_1", onForBots: true, connectedAt: at },
    ]);
  });

  it("has one switch for the App and one for each account, by the ID of the server", () => {
    const [app] = appsOfUser([composio], [server("mcp_1", false)]) as [AppConnection];
    expect(on(app, {})).toEqual(["acc_c"]);
    expect(on(app, { appAccountChoices: { mcp_1: true } })).toEqual(["acc_c", "acc_mcp_1"]);
    // The switch of the App keeps the choices.
    const off = { disabledApps: ["notion"], disabledMcpServers: ["mcp_1"], appAccountChoices: { mcp_1: true } };
    expect(on(app, off)).toEqual([]);
    expect(isAppOff(app, { ...settings, ...off })).toBe(true);
    expect(appStateOfBot(app, { ...settings, ...off })).toBe("off");
    // Each account is off, and the App is on.
    expect(isAppOff(app, { ...settings, appAccountChoices: { acc_c: false } })).toBe(false);
    // From before #238, only one of the two switches can be off.
    expect(on(app, { ...off, disabledMcpServers: [] })).toEqual(["acc_mcp_1"]);
    expect(isMcpServerOn({ id: "mcp_1", onForBots: false }, settings)).toBe(false);
  });
});

describe("namedAccounts (#233)", () => {
  const accounts = [
    { id: "w", name: "Work" },
    { id: "eu", name: "Work EU" },
    { id: "p", name: "R&D (EU)" },
    { id: "at", name: "alex@example.com" },
    { id: "none", name: null },
  ];
  it.each([
    ["Send it from Work.", ["w"]],
    ["use my work Gmail", ["w"]],
    ["Gmail Work", ["w"]],
    ["Send it from Work EU", ["eu"]],
    ["Compare Work EU and Work", ["eu", "w"]],
    ["read R&D  (EU) mail", ["p"]],
    ["Email Sam about my work", []],
    ["Send the Workbook", []],
    ["Ask team@Work.com", []],
    ["Send it to alex@example.com", []],
    ["Send it", []],
    ["", []],
  ])("%s: %j", (text, ids) => {
    expect(namedAccounts(text, "Gmail", accounts)).toEqual(ids);
  });
});
