import { describe, expect, it } from "vite-plus/test";
import { applyParams } from "./navigation";
import { closedSettingsParams, isSettingsOpen, resolveSettingsView, settingsParams } from "./settings-route";
import { parseSkillLink } from "./skill-link";

const view = (q: string, hash = "") => resolveSettingsView(new URLSearchParams(q), hash);

describe("Settings Modal address (routes.md)", () => {
  it("opens on `?settings` and closes without it", () => {
    expect(isSettingsOpen(new URLSearchParams("settings=models"))).toBe(true);
    expect(isSettingsOpen(new URLSearchParams("settings"))).toBe(true);
    expect(isSettingsOpen(new URLSearchParams("panel=profile"))).toBe(false);
  });

  it("resolves every drill-in", () => {
    expect(view("settings=account").view).toEqual({ page: "account" });
    expect(view("settings=account", "notifications").view).toEqual({ page: "account", section: "notifications" });
    expect(view("settings=notifications")).toEqual({
      tab: "account",
      view: { page: "account", section: "notifications" },
    });
    expect(view("settings=models&provider=anthropic").view).toEqual({ page: "provider", provider: "anthropic" });
    expect(view("settings=models&add=provider").view).toEqual({ page: "add-provider" });
    expect(view("settings=apps&q=google").view).toEqual({ page: "apps", q: "google" });
    expect(view("settings=apps&add=mcp").view).toEqual({ page: "add-mcp" });
    expect(view("settings=apps&mcp=m1").view).toEqual({ page: "mcp", id: "m1" });
    expect(view("settings=skills&add=skill").view).toEqual({ page: "add-skill" });
    expect(view("settings=skills&add=skill&review=weekly").view).toEqual({ page: "skill-review", skill: "weekly" });
    expect(view("settings=computers&pair=desktop").view).toEqual({ page: "computers", pair: true });
    expect(view("settings=computers&add=cloud").view).toEqual({ page: "computers", pair: false, add: "cloud" });
    expect(applyParams("", settingsParams({ page: "computers", pair: false, add: "cloud" }))).toBe(
      "?settings=computers&add=cloud",
    );
    expect(view("settings=unknown").tab).toBe("account");
  });

  it("builds params that round-trip and clear other drill-ins", () => {
    const start = "?settings=models&provider=openai&thread=t1";
    const next = applyParams(start, settingsParams({ page: "skill-review", skill: "weekly" }));
    expect(next).toBe("?settings=skills&thread=t1&add=skill&review=weekly");
    expect(view(next.slice(1)).view).toEqual({ page: "skill-review", skill: "weekly" });
    expect(applyParams(next, closedSettingsParams())).toBe("?thread=t1");
  });

  it("keeps `?settings` as a bare key", () => {
    expect(applyParams("", { settings: "" })).toBe("?settings");
  });
});

describe("parseSkillLink", () => {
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
