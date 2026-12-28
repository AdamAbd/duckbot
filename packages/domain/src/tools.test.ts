import { describe, expect, it } from "vite-plus/test";
import { classifyAppTool } from "./app-tool-class";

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
