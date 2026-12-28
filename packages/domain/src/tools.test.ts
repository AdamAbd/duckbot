import { describe, expect, it } from "vite-plus/test";
import { classifyAppTool } from "./app-tool-class";
import { VendorEntry, skillVersion } from "./tools";

describe("classifyAppTool (EG-02)", () => {
  it.each([
    "TRELLO_CREATE_LIST",
    "GITHUB_UPDATE_CHECK_RUN",
    "SPOTIFY_ADD_ITEMS_TO_LIST",
    "GMAIL_MARK_AS_READ",
    "GOOGLESHEETS_FIND_REPLACE",
  ])("%s is a write, also with a read-only tag", (slug) => {
    expect(classifyAppTool(slug)).toBe("write");
    expect(classifyAppTool(slug, ["readOnlyHint"])).toBe("write");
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
    expect(classifyAppTool(slug)).toBe(actionClass);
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
