import { expect, it } from "vite-plus/test";
import { settingsTabs } from "./settings-route";
import { searchSettings } from "./settings-search";
import type { SettingsTab } from "./settings-tab";

type Surface = Parameters<typeof searchSettings>[2];
const find = (query: string, surface: Surface = "web", tabs = settingsTabs(surface === "mobile")) =>
  searchSettings(tabs, query, surface).map((f) => f.id);

it("finds a setting on each tab by its name", () => {
  for (const surface of ["web", "desktop", "mobile"] as const)
    for (const tab of settingsTabs(surface === "mobile")) {
      const shown = tab.settings.filter(
        (s) => (surface === "desktop" || !s.desktopOnly) && (surface !== "mobile" || !s.notOnMobile),
      );
      expect(shown.length).toBeGreaterThan(0);
      for (const { label } of shown) expect(find(label, surface)).toContain(`${tab.id}/${label}`);
    }
});

it("finds by a part, by other words, and in any case and order", () => {
  expect(find("  BACKGROUND ")).toEqual(["models/Background model"]);
  expect(find("model main")).toEqual(["models/Main model"]);
  expect(find("dark")).toEqual(["general/Theme"]);
  expect(find("infisical")).toEqual(["vault/Secret manager"]);
  expect(find("")).toEqual([]);
  expect(find("   ")).toEqual([]);
  expect(find("zzz")).toEqual([]);
});

it("finds the settings of a tab by the name of the tab, only when no setting matches", () => {
  expect(find("vaul")).toEqual(["vault/Secrets", "vault/Secret manager"]);
  expect(find("backup")).toEqual(["models/Backup model"]);
});

it("finds only what the Surface has", () => {
  expect(find("open at login", "desktop")).toEqual(["general/Open at login"]);
  for (const surface of ["web", "mobile"] as const) {
    expect(find("open at login", surface)).toEqual([]);
    expect(find("general", surface)).not.toContain("general/Open at login");
  }
  expect(find("send with")).toEqual(["general/Send with"]);
  expect(find("send with", "mobile")).toEqual([]);
});

it("finds the tab Notifications by its name and by its choices", () => {
  for (const surface of ["web", "desktop", "mobile"] as const) {
    expect(find("notifications", surface)).toEqual([
      "notifications/Tell me about",
      "notifications/Devices",
      "notifications/Quiet hours",
    ]);
    expect(find("needs you", surface)).toEqual(["notifications/Tell me about"]);
  }
  expect(find("this phone", "mobile")).toEqual(["notifications/Devices"]);
});

it("finds the Email tab by the service, the domain and the senders", () => {
  for (const surface of ["web", "desktop", "mobile"] as const) {
    expect(find("resend", surface)).toEqual(["email/Email service"]);
    expect(find("domain", surface)).toEqual(["email/Email service"]);
    expect(find("allowed senders", surface)).toEqual(["email/Allowed senders"]);
  }
});

it("finds the settings of a new tab from its own list", () => {
  const added = {
    id: "letters",
    label: "Letters",
    settings: [{ label: "Letterhead" }, { label: "Signature", notOnMobile: true }],
  } as unknown as SettingsTab;
  const tabs = [...settingsTabs(false), added];
  expect(find("letterhead", "web", tabs)).toEqual(["letters/Letterhead"]);
  expect(find("signature", "web", tabs)).toEqual(["letters/Signature"]);
  expect(find("signature", "mobile", tabs)).toEqual([]);
});
