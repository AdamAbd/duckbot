import { describe, expect, it } from "vite-plus/test";
import { APP_CATALOG, AppCatalogItem, START_APPS, appName, appUsageRank } from "./index";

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

  it("gives a usage rank only for a file in usage order", () => {
    const [first, second] = APP_CATALOG;
    expect([first, second].map((a) => appUsageRank(a!.toolkit, "usage"))).toEqual([0, 1]);
    expect(appUsageRank(first!.toolkit, "composio")).toBeNull();
    expect(appUsageRank("not_there", "usage")).toBeNull();
  });
});
