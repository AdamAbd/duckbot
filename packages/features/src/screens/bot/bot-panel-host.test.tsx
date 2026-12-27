// @vitest-environment jsdom
import { AppShell, duckAvatarSrc } from "@duckbot/ui";
import { ApiError } from "@duckbot/data";
import { presetPolicy, type BotSettings } from "@duckbot/domain";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { BOT, MemoryNavigation, Providers, USER, fakeClient, stubDom } from "../settings/test-utils";
import { BotPanelHost } from "./bot-panel-host";

beforeAll(stubDom);
afterEach(cleanup);

function settings(over: Partial<BotSettings> = {}): BotSettings {
  return {
    brain: {},
    policy: presetPolicy("ask-for-changes"),
    heartbeat: { enabled: true, quietHours: { start: "22:00", end: "07:00" } },
    runLimit: { runsPerDay: 50, codingAgentMinutes: 30 },
    mode: "simple",
    execution: "cloud",
    workingFolder: null,
    disabledApps: [],
    disabledSkills: [],
    disabledMcpServers: [],
    ...over,
  } as BotSettings;
}

function mount(initial: string, methods: Parameters<typeof fakeClient>[0]) {
  const href = { current: "" };
  const client = fakeClient({
    listBots: async () => [BOT],
    me: async () => ({ user: USER, bots: [BOT], hasModelKey: true }),
    listSkills: async () => [],
    listApps: async () => ({ configured: true, catalog: [], connections: [] }),
    ...methods,
  });
  render(
    <Providers client={client}>
      <MemoryNavigation initial={initial} hrefRef={href}>
        <BotPanelHost />
      </MemoryNavigation>
    </Providers>,
  );
  return href;
}

describe("BotPanelHost · Policy", () => {
  it("overlays the chat and uses the saved character for a custom slug", async () => {
    mount("/chat/t3-sahur?panel=policy", {
      listBots: async () => [{ ...BOT, slug: "t3-sahur", name: "T3 Sahur", character: "research-bot" }],
      getBotSettings: async () => settings(),
    });
    const dialog = await screen.findByRole("dialog", { name: "T3 Sahur" });
    expect(dialog.getAttribute("data-side")).toBe("right");
    expect(dialog.querySelector('[data-slot="duck-avatar"]')?.getAttribute("src")).toBe(
      duckAvatarSrc("research-bot", 48),
    );
    const overlay = document.querySelector('[data-slot="sheet-overlay"]');
    expect(overlay).toBeTruthy();
    expect(overlay?.className).not.toMatch(/bg-alpha-black-10/);
  });

  it("keeps the backdrop inside the chat when the sidebar changes width", () => {
    const shell = (width: number, open: boolean) => (
      <AppShell sidebar={<aside style={{ width }} />} dimMain={open}>
        Chat
      </AppShell>
    );
    const { container, rerender } = render(shell(320, true));
    const backdrop = () => container.querySelector('[data-slot="main-backdrop"]');
    expect(backdrop()?.parentElement?.tagName).toBe("MAIN");
    expect(backdrop()?.className).toMatch(/bg-alpha-black-10/);
    rerender(shell(52, true));
    expect(backdrop()?.parentElement?.tagName).toBe("MAIN");
    rerender(shell(52, false));
    expect(backdrop()).toBeNull();
  });

  it("labels the tab Policy, never Rules", async () => {
    mount("/chat/chief-of-staff?panel=policy", { getBotSettings: async () => settings() });
    expect(await screen.findByRole("tab", { name: "Policy" })).toBeTruthy();
    expect(screen.queryByText(/rules/i)).toBeNull();
    expect(await screen.findByText("Ask for changes")).toBeTruthy();
    expect(screen.getByText("Act freely")).toBeTruthy();
    expect(screen.getByText("Ask everything")).toBeTruthy();
  });

  it("changes the preset through the API", async () => {
    const updatePolicy = vi.fn(async () => settings({ policy: presetPolicy("act-freely") }));
    mount("/chat/chief-of-staff?panel=policy", { getBotSettings: async () => settings(), updatePolicy });
    fireEvent.click(await screen.findByRole("radio", { name: "Act freely" }));
    await waitFor(() => expect(updatePolicy).toHaveBeenCalledWith("chief-of-staff", { preset: "act-freely" }));
    expect(await screen.findByText("Double-check risky steps")).toBeTruthy();
  });

  it("never offers Allow for Spend and Destructive in Advanced Mode", async () => {
    mount("/chat/chief-of-staff?panel=policy&mode=advanced", { getBotSettings: async () => settings() });
    fireEvent.click(await screen.findByRole("combobox", { name: "Spend level" }));
    const list = await screen.findByRole("listbox");
    expect(within(list).queryByRole("option", { name: "Allow" })).toBeNull();
    expect(within(list).getByRole("option", { name: "Ask" })).toBeTruthy();
    fireEvent.keyDown(list, { key: "Escape" });
    fireEvent.click(screen.getByRole("combobox", { name: "Write level" }));
    expect(within(await screen.findByRole("listbox")).getByRole("option", { name: "Allow" })).toBeTruthy();
  });

  it("explains a refused change (409) and keeps the server value", async () => {
    const getBotSettings = vi.fn(async () => settings());
    const updatePolicy = vi.fn(async () => {
      throw new ApiError(409, "conflict", "spend can never be permanent Allow");
    });
    mount("/chat/chief-of-staff?panel=policy&mode=advanced", { getBotSettings, updatePolicy });
    fireEvent.click(await screen.findByRole("combobox", { name: "Execute level" }));
    const allow = within(await screen.findByRole("listbox")).getByRole("option", { name: "Allow" });
    fireEvent.pointerDown(allow);
    fireEvent.click(allow);
    expect(await screen.findByText("Choose Ask or Deny for Spend and Destructive. Allow is unavailable.")).toBeTruthy();
    await waitFor(() => expect(getBotSettings.mock.calls.length).toBeGreaterThan(1));
  });

  it("closes on Esc and drops the panel params", async () => {
    const href = mount("/chat/chief-of-staff?panel=policy&thread=main", { getBotSettings: async () => settings() });
    const panel = await screen.findByTestId("bot-panel");
    await screen.findByText("Ask for changes");
    fireEvent.keyDown(panel, { key: "Escape" });
    await waitFor(() => expect(href.current).toBe("/chat/chief-of-staff?thread=main"));
  });

  it("goes back from a drill-in on Esc", async () => {
    const href = mount("/chat/chief-of-staff?panel=policy&view=runs", { getBotSettings: async () => settings() });
    await screen.findByText("Runs per day");
    fireEvent.keyDown(await screen.findByTestId("bot-panel"), { key: "Escape" });
    await waitFor(() => expect(href.current).toBe("/chat/chief-of-staff?panel=policy"));
  });
});

describe("BotPanelHost · Computer", () => {
  it("shows the read-only folder list from the Desktop app allowlist", async () => {
    mount("/chat/chief-of-staff?panel=profile&view=computer", {
      getBotSettings: async () => settings({ execution: "desktop" }),
      getComputers: async () => ({
        desktops: [
          {
            id: "dsk_0123456789abcdefghijklmnop",
            name: "Test Mac",
            platform: "macos",
            appVersion: "0.1.0",
            presence: "online",
            pairedAt: "2026-01-01T00:00:00.000Z",
            lastSeenAt: "2026-01-01T00:00:00.000Z",
            folders: [{ path: "/tmp/proof-repo", name: "proof-repo" }],
            foldersUpdatedAt: "2026-01-01T00:00:00.000Z",
            agents: [],
            agentsCheckedAt: null,
            activeRuns: 0,
          },
        ],
        computer: { hasKey: false, status: "none", computer: null, agents: [], checkedAt: null },
      }),
    });
    expect(await screen.findByText("Test Mac")).toBeTruthy();
    expect(screen.getByText("Private to this Bot. Choose a project only when needed.")).toBeTruthy();
    expect(screen.getByRole("combobox", { name: "Working folder" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add folder" })).toBeNull();
  });
});

it("offers Coding Agents only in Main model and links to Computer setup", async () => {
  const save = vi.fn(async () => settings({ brain: { agent: "codex" } }));
  mount("/chat/chief-of-staff?panel=profile&view=brain", {
    getBotSettings: async () => settings(),
    getModelSlots: async () => ({ main: null, backup: null, background: null }),
    getComputers: async () => ({
      desktops: [],
      computer: { hasKey: false, status: "none", computer: null, agents: [], checkedAt: null },
    }),
    listVendors: async () => [],
    setBotBrain: save,
  });
  const trigger = await screen.findByRole("combobox", { name: "Main model" });
  fireEvent.click(trigger);
  const codex = await screen.findByRole("option", { name: "Codex" });
  fireEvent.pointerDown(codex);
  fireEvent.click(codex);
  await waitFor(() => expect(save).toHaveBeenCalledWith("chief-of-staff", { agent: "codex" }));
  expect(await screen.findByText(/Choose a Desktop or Instabox/)).toBeTruthy();
  fireEvent.click(screen.getByRole("combobox", { name: "Background model" }));
  await screen.findByRole("listbox");
  expect(screen.queryByRole("option", { name: "Codex" })).toBeNull();
});

it("reads the saved review switch when the User opens Act freely again", async () => {
  let saved = false;
  const getBotSettings = async () => settings({ policy: { ...presetPolicy("act-freely"), autoReview: saved } });
  const updatePolicy = vi.fn(async (_bot: string, patch: { autoReview: boolean }) => {
    saved = patch.autoReview;
    return getBotSettings();
  });
  const open = () => mount("/chat/chief-of-staff?panel=policy", { getBotSettings, updatePolicy });
  const toggle = () => screen.findByRole("switch", { name: "Double-check risky steps" });
  open();
  fireEvent.click(await toggle());
  await waitFor(() => expect(updatePolicy).toHaveBeenCalledWith(BOT.slug, { autoReview: true }));
  cleanup();
  open();
  expect((await toggle()).getAttribute("aria-checked")).toBe("true");
});
