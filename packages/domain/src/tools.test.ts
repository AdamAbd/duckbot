import { describe, expect, it } from "vite-plus/test";
import { classifyAppTool, knownAppToolClass, toolkitOfSlug } from "./app-tool-class";
import {
  VendorEntry,
  allAppAccounts,
  appStateOfBot,
  namesAccount,
  skillVersion,
  type AppAccount,
  type AppConnection,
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

  it("reads the account of a server that sends no list", () =>
    expect(allAppAccounts(app())).toMatchObject([{ id: "", identity: "a@example.com", onForBots: true }]));
});

describe("namesAccount (#233)", () => {
  const work = { name: "Work", identity: "alex@example.com" };
  it.each([
    ["Send it from Work.", true],
    ["work", true],
    ["Use alex@example.com, please.", true],
    ["Send the workbook", false],
    ["Send it to alex@example.com.au", false],
    ["Send it to my-alex@example.com", false],
    ["Ask team@work.com", false],
    ["Send it", false],
    ["", false],
  ])("%s: %s", (text, named) => {
    expect(namesAccount(text, work)).toBe(named);
  });
  it("reads a name with symbols and spaces, and no name at all", () => {
    expect(namesAccount("read R&D  (EU) mail", { name: "R&D (EU)", identity: null })).toBe(true);
    expect(namesAccount("anything", { name: null, identity: null })).toBe(false);
  });
});
