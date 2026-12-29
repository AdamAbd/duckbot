import { describe, expect, it } from "vite-plus/test";
import { APP_CATALOG, AppCatalogItem, START_APPS, appConnectionType, appName, appSource, appUsageRank } from "./index";
import { MCP_APPS, mcpClientPage } from "./app-mcp";

describe("the App catalog file", () => {
  it("has valid Apps, each one time, and every App of `Start here`", () => {
    for (const app of APP_CATALOG) {
      expect(AppCatalogItem.parse({ ...app, connected: false }).category).toBe(app.category);
      expect(app.description).not.toBe("");
    }
    const toolkits = APP_CATALOG.map((a) => a.toolkit);
    expect(new Set(toolkits).size).toBe(toolkits.length);
    for (const toolkit of START_APPS) expect(toolkits).toContain(toolkit);
  });

  it("names an App, also when it is not in the catalog", () => {
    expect(appName("googlecalendar")).toBe("Google Calendar");
    expect(appName("not_there")).toBe("not_there");
  });

  // Each server has a passed test in ADR 0015. Notion and Linear are from #224: their live sign-in is an owner step.
  it("connects only the tested servers through MCP, with a source and a date for each address", () => {
    expect(MCP_APPS.map((a) => a.toolkit)).toEqual(["notion", "linear", "exa", "context7", "huggingface"]);
    const docs = ["developers.notion.com", "linear.app", "exa.ai", "context7.com", "huggingface.co"];
    expect(MCP_APPS.map((a) => new URL(a.mcp.docs).hostname)).toEqual(docs);
    for (const { toolkit, name, mcp } of MCP_APPS) {
      expect(new URL(mcp.url).protocol).toBe("https:");
      expect(mcp.checkedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(mcp.scope.length).toBeGreaterThan(0);
      expect(appSource(name, appConnectionType(toolkit))).toBe(`${name} MCP server`);
    }
  });

  it("has the key of each App that uses one: its header, and a page of the same vendor", () => {
    const keys = MCP_APPS.flatMap(({ toolkit, mcp }) => (mcp.key ? [[toolkit, mcp.key.header, mcp.key.page]] : []));
    expect(keys).toEqual([
      ["exa", "x-api-key", "https://dashboard.exa.ai/api-keys"],
      ["context7", "authorization", "https://context7.com/dashboard"],
      ["huggingface", "authorization", "https://huggingface.co/settings/tokens"],
    ]);
  });

  it("has no Google App with direct MCP (ADR 0015)", () => {
    for (const { toolkit, name, mcp } of MCP_APPS) {
      expect(`${toolkit} ${name} ${mcp.developer}`).not.toMatch(/google|gmail|youtube/i);
      for (const address of [mcp.url, mcp.docs, `https://${mcp.website}`])
        expect(new URL(address).hostname).not.toMatch(/(^|\.)(google|googleapis|gmail|youtube)\.[a-z.]+$/);
    }
    const google = APP_CATALOG.filter((a) => /google|gmail|youtube/i.test(`${a.toolkit} ${a.name}`));
    expect(google.length).toBeGreaterThan(5);
    for (const { toolkit } of google) expect(appConnectionType(toolkit)).toBe("composio");
  });

  it("has a page for the client ID only for the known servers", () => {
    expect(mcpClientPage("https://mcp.slack.com/mcp")).toBe("https://api.slack.com/apps");
    for (const url of ["https://mcp.slack.com.evil.org/mcp", "http://mcp.slack.com/mcp", "https://mcp.vendor.org"])
      expect(mcpClientPage(url)).toBeNull();
  });

  it("gives a usage rank only for a file in usage order", () => {
    const [first, second] = APP_CATALOG;
    expect([first, second].map((a) => appUsageRank(a!.toolkit, "usage"))).toEqual([0, 1]);
    expect(appUsageRank(first!.toolkit, "composio")).toBeNull();
    expect(appUsageRank("not_there", "usage")).toBeNull();
  });
});
