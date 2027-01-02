import { describe, expect, it } from "vite-plus/test";
import { SkillReviewInput } from "@duckbot/domain";
import { applyParams } from "./navigation";
import {
  closedSettingsParams,
  isSettingsOpen,
  resolveSettings,
  settingsParamNames,
  settingsParams,
  settingsTabs,
} from "./settings-route";
import { parseSkillLink } from "./skill-link";

/** Which page opens: the tab, the title of a detail page, and its parameters. */
function view(q: string, hash = "", mobile = false) {
  const { tab, page, params } = resolveSettings(new URLSearchParams(q), hash, settingsTabs(mobile));
  return { tab: tab.id, page: tab.pages.indexOf(page), params };
}
const first = (tab: string, params = {}) => ({ tab, page: 0, params });

describe("Settings Modal address (routes.md)", () => {
  it("opens on `?settings` and closes without it", () => {
    expect(isSettingsOpen(new URLSearchParams("settings=models"))).toBe(true);
    expect(isSettingsOpen(new URLSearchParams("settings"))).toBe(true);
    expect(isSettingsOpen(new URLSearchParams("panel=profile"))).toBe(false);
  });

  it("opens the same page as before for each link", () => {
    expect(view("settings=account")).toEqual(first("account"));
    for (const tab of ["general", "notifications", "models", "apps", "skills", "email", "vault", "computers", "usage"])
      expect(view(`settings=${tab}`)).toEqual(first(tab));
    expect(view("settings=apps&q=google")).toEqual(first("apps", { q: "google" }));
    expect(view("settings=computers&add=cloud")).toEqual(first("computers", { add: "cloud" }));
    const detail = (q: string) => {
      const { tab, page, params } = resolveSettings(new URLSearchParams(q), "", settingsTabs(false));
      return [tab.id, page.when, params];
    };
    expect(detail("settings=models&provider=anthropic")).toEqual([
      "models",
      { provider: true },
      { provider: "anthropic" },
    ]);
    expect(detail("settings=models&add=provider")).toEqual(["models", { add: "provider" }, { add: "provider" }]);
    expect(detail("settings=apps&add=mcp")).toEqual(["apps", { add: "mcp" }, { add: "mcp" }]);
    for (const show of ["sign-in", "devices", "agents"])
      expect(detail(`settings=account&show=${show}`)).toEqual(["account", { show }, { show }]);
    expect(detail("settings=email&show=setup&view=board")).toEqual(["email", { show: "setup" }, { show: "setup" }]);
    // Tasks and the Bot Panel keep `view` of the page below Settings.
    expect(detail("settings=apps&show=connected&view=board")).toEqual([
      "apps",
      { show: "connected" },
      { show: "connected" },
    ]);
    expect(applyParams("?view=board&settings=apps&show=connected", closedSettingsParams())).toBe("?view=board");
    expect(detail("settings=apps&mcp=m1")).toEqual(["apps", { mcp: true }, { mcp: "m1" }]);
    const updateReview = resolveSettings(
      new URLSearchParams("settings=skills&skill=w&review=update"),
      "",
      settingsTabs(false),
    );
    expect(updateReview.params).toEqual({ skill: "w", review: "update" });
    expect(detail("settings=skills&skill=weekly")).toEqual(["skills", { skill: true }, { skill: "weekly" }]);
    expect(detail("settings=skills&add=skill")).toEqual(["skills", { add: "skill" }, { add: "skill" }]);
    expect(detail("settings=skills&add=skill&review=weekly")).toEqual([
      "skills",
      { add: "skill", review: true },
      { add: "skill", review: "weekly" },
    ]);
    expect(detail("settings=computers&desktop=d1")).toEqual(["computers", { desktop: true }, { desktop: "d1" }]);
    expect(detail("settings=computers&computer=c1")).toEqual(["computers", { computer: true }, { computer: "c1" }]);
    expect(detail("settings=computers&pair=desktop")).toEqual(["computers", { pair: "desktop" }, { pair: "desktop" }]);
  });

  it("opens Notifications for each old link, on each Surface", () => {
    for (const mobile of [false, true]) {
      expect(view("settings=notifications", "", mobile)).toEqual(first("notifications"));
      expect(view("settings=account", "notifications", mobile)).toEqual(first("notifications"));
      expect(view("settings=vault", "notifications", mobile)).toEqual(first("vault"));
    }
  });

  it("opens a valid page for an unknown value", () => {
    expect(view("settings=unknown")).toEqual(first("account"));
    expect(view("settings=apps&add=unknown&mcp=")).toEqual(first("apps"));
    expect(view("settings=vault&provider=openai")).toEqual(first("vault"));
  });

  it("builds params that round-trip and clear the other pages", () => {
    const start = "?settings=models&provider=openai&thread=t1";
    const next = applyParams(start, settingsParams("skills", { add: "skill", review: "weekly" }));
    expect(next).toBe("?settings=skills&thread=t1&add=skill&review=weekly");
    expect(applyParams(next, closedSettingsParams())).toBe("?thread=t1");
    expect(applyParams("?settings=apps&q=lin", settingsParams("apps", { q: "" }))).toBe("?settings=apps");
  });

  it("keeps `?settings` as a bare key", () => {
    expect(applyParams("", { settings: "" })).toBe("?settings");
  });
});

describe("the tab list", () => {
  it("shows the tabs of today in two groups, in the order of the design", () => {
    const groups = (mobile: boolean) =>
      ["You", "Bots"].map((group) => [
        group,
        settingsTabs(mobile)
          .filter((t) => t.group === group)
          .map((t) => t.label),
      ]);
    const bots = ["Bots", ["Bots", "Models", "Apps", "Skills", "Email", "Vault", "Computers"]];
    for (const mobile of [false, true])
      expect(groups(mobile)).toEqual([["You", ["Account", "General", "Notifications", "Usage"]], bots]);
  });

  it("owns each parameter, and each search entry opens a page that exists", () => {
    expect(settingsParamNames().sort((a, b) => (a < b ? -1 : 1))).toEqual([
      "add",
      "agent",
      "app",
      "bot",
      "computer",
      "confirmFailed",
      "confirmed",
      "data",
      "delete",
      "desktop",
      "edit",
      "error",
      "error_description",
      "linkFailed",
      "mcp",
      "pair",
      "provider",
      "q",
      "ready",
      "remove",
      "review",
      "settings",
      "share",
      "sharedBot",
      "show",
      "skill",
      "slot",
      "view",
    ]);
    for (const tab of settingsTabs(true))
      for (const { label, params } of tab.settings) {
        const search = new URLSearchParams(applyParams("", settingsParams(tab.id, params)));
        const opened = resolveSettings(search, "", settingsTabs(true));
        expect([label, opened.tab.id, opened.params]).toEqual([label, tab.id, params ?? {}]);
      }
  });
});

describe("parseSkillLink", () => {
  it("opens the same Skill from a repository row or its GitHub link", () => {
    const input = { source: "github", repo: "a/b", ref: "main", path: "tools/My Skill" };
    expect(SkillReviewInput.safeParse(input).success).toBe(true);
    for (const name of ["My Skill", "My%20Skill"]) {
      expect(parseSkillLink("https://github.com/a/b/blob/main/tools/" + name + "/SKILL.md")).toEqual(input);
    }
    for (const path of ["../x", "x/./y", "x//y", "%2e%2e/x", "x%2fy", "x%5cy", "x%252fy", "x%00"]) {
      expect(SkillReviewInput.safeParse({ ...input, path }).success).toBe(false);
      expect(parseSkillLink("https://github.com/a/b/tree/main/" + path)).toBeNull();
    }
  });

  it("resolves the featured Skills and strips browser query parameters", () => {
    expect(parseSkillLink("ponytail")).toMatchObject({ repo: "dietrichgebert/ponytail", path: "skills/ponytail" });
    expect(parseSkillLink("grill-me")).toMatchObject({
      repo: "mattpocock/skills",
      path: "skills/productivity/grill-me",
    });
    expect(parseSkillLink("https://skills.sh/mattpocock/skills/grill-me?ref=example")).toMatchObject({
      path: "grill-me",
    });
  });
  it("reads GitHub and skills.sh links", () => {
    expect(parseSkillLink("github.com/acme/skills")).toEqual({ source: "github", repo: "acme/skills", path: "" });
    expect(parseSkillLink("https://github.com/acme/skills/tree/main/skills/weekly-review")).toEqual({
      source: "github",
      repo: "acme/skills",
      path: "skills/weekly-review",
      ref: "main",
    });
    expect(parseSkillLink("acme/skills/skills/weekly-review")).toEqual({
      source: "github",
      repo: "acme/skills",
      path: "skills/weekly-review",
    });
    expect(parseSkillLink("skills.sh/acme/inbox-zero")?.source).toBe("skills.sh");
    expect(parseSkillLink("example.com/a/b")).toBeNull();
    expect(parseSkillLink("not a link")).toBeNull();
  });
});
