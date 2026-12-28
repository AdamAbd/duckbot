import { describe, expect, it } from "vite-plus/test";
import { APP_CATALOG, AppCatalogItem, START_APPS, appConnectionType, appName, appSource, appUsageRank } from "./index";
import { MCP_APPS } from "./app-mcp";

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

  it("connects only Notion and Linear through MCP, with a source and a date for each address", () => {
    expect(MCP_APPS.map((a) => a.toolkit)).toEqual(["notion", "linear"]);
    for (const { toolkit, name, mcp } of MCP_APPS) {
      expect(new URL(mcp.url).protocol).toBe("https:");
      expect(new URL(mcp.docs).hostname).toMatch(new RegExp(`${toolkit}\\.(com|app)$`));
      expect(mcp.checkedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(mcp.scope.length).toBeGreaterThan(0);
      expect(appSource(name, appConnectionType(toolkit))).toBe(`${name} MCP server`);
    }
    for (const google of ["gmail", "googlecalendar", "googledrive"])
      expect(appSource(appName(google), appConnectionType(google))).toBe("Composio");
  });

  it("gives a usage rank only for a file in usage order", () => {
    const [first, second] = APP_CATALOG;
    expect([first, second].map((a) => appUsageRank(a!.toolkit, "usage"))).toEqual([0, 1]);
    expect(appUsageRank(first!.toolkit, "composio")).toBeNull();
    expect(appUsageRank("not_there", "usage")).toBeNull();
  });
});
