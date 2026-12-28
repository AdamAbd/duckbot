// @vitest-environment jsdom
import { duckAvatarSrc } from "@duckbot/ui";
import { ApiError } from "@duckbot/data";
import { presetPolicy, type BotSettings } from "@duckbot/domain";
import { onlineManager } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { BOT, MemoryNavigation, Providers, USER, fakeClient, stubDom } from "../settings/test-utils";
import { BotPanelHost } from "./bot-panel-host";

beforeAll(stubDom);
const phone = (matches: boolean) =>
  vi.stubGlobal("matchMedia", () => ({ matches, addEventListener() {}, removeEventListener() {} }));
afterEach(() => {
  cleanup();
  onlineManager.setOnline(true);
  vi.unstubAllGlobals();
});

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
    instructions: "",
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

const PROFILE = "/chat/chief-of-staff?panel=profile";
const field = (name: string) => screen.findByRole<HTMLInputElement>("textbox", { name });
const type = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } });

describe("BotPanelHost · panel", () => {
  it("is beside the chat, with the saved character for a custom slug, and takes the focus", async () => {
    mount("/chat/t3-sahur?panel=policy", {
      listBots: async () => [{ ...BOT, slug: "t3-sahur", name: "T3 Sahur", character: "research-bot" }],
      getBotSettings: async () => settings(),
    });
    const panel = await screen.findByRole("complementary", { name: "T3 Sahur" });
    expect(panel.querySelector('[data-slot="duck-avatar"]')?.getAttribute("src")).toBe(
      duckAvatarSrc("research-bot", 32),
    );
    expect(document.querySelector('[data-slot="sheet-overlay"],[data-slot="drawer-overlay"]')).toBeNull();
    expect(panel.contains(document.activeElement)).toBe(true);
    expect(within(panel).getByRole("button", { name: "Close" })).toBeTruthy();
  });

  it("is a drawer without × on a phone, and Escape leaves a page before it closes the drawer", async () => {
    phone(true);
    const href = mount(`${PROFILE}&view=skills`, { getBotSettings: async () => settings() });
    const drawer = await screen.findByRole("dialog", { name: "Skills" });
    expect(drawer.dataset["slot"]).toBe("drawer-content");
    expect(within(drawer).queryByRole("button", { name: "Close" })).toBeNull();
    fireEvent.keyDown(drawer, { key: "Escape" });
    await waitFor(() => expect(href.current).toBe(PROFILE));
    fireEvent.keyDown(await screen.findByRole("dialog", { name: BOT.name }), { key: "Escape" });
    await waitFor(() => expect(href.current).toBe("/chat/chief-of-staff"));
  });

  it("ignores Escape from the chat", async () => {
    const href = mount(PROFILE, { getBotSettings: async () => settings() });
    await field("Instructions");
    const composer = document.body.appendChild(document.createElement("textarea"));
    fireEvent.keyDown(composer, { key: "Escape" });
    composer.remove();
    expect(href.current).toBe(PROFILE);
    fireEvent.keyDown(document.body, { key: "Escape" });
    await waitFor(() => expect(href.current).toBe("/chat/chief-of-staff"));
  });

  it.each([
    ["models", "Models"],
    ["brain", "Models"],
    ["computers", "Computers"],
    ["computer", "Computers"],
  ])("view=%s opens %s, and Back returns to Profile of the same Bot", async (view, title) => {
    const other = { ...BOT, id: "bot_2", slug: "code-bot", name: "Code Bot" };
    const href = mount(`/chat/code-bot?panel=profile&view=${view}`, {
      listBots: async () => [BOT, other],
      getBotSettings: async () => settings(),
    });
    expect(await screen.findByRole("heading", { name: title })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect((await field("Name")).value).toBe("Code Bot");
    expect(href.current).toBe("/chat/code-bot?panel=profile");
  });

  it.each([false, true])("shows loading, then an error with a retry (phone: %s)", async (isPhone) => {
    phone(isPhone);
    let fail: (error: Error) => void = () => {};
    const listBots = vi
      .fn<() => Promise<unknown>>(async () => [BOT])
      .mockImplementationOnce(() => new Promise((_, reject) => (fail = reject)));
    mount(PROFILE, { listBots, getBotSettings: async () => settings() });
    expect(await screen.findByRole("progressbar", { name: "Loading" })).toBeTruthy();
    fail(new ApiError(500, "internal", "Internal error"));
    expect(await screen.findByText("Could not load this Bot")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect((await field("Name")).value).toBe(BOT.name);
  });

  it("says that a deleted Bot is gone", async () => {
    mount("/chat/old-bot?panel=profile", { getBotSettings: async () => settings() });
    expect(await screen.findByText("This Bot is gone")).toBeTruthy();
  });
});

describe("BotPanelHost · name and instructions", () => {
  /** A server that keeps what it gets. */
  function server() {
    const saved = { name: BOT.name, instructions: "Keep my week clear." };
    const updateBot = vi.fn(async (_bot: string, body: Partial<typeof saved>) => {
      Object.assign(saved, body);
      return { ...BOT, name: saved.name };
    });
    return {
      saved,
      updateBot,
      listBots: async () => [{ ...BOT, description: "The description.", name: saved.name }],
      getBotSettings: async () => settings({ instructions: saved.instructions }),
    };
  }
  const save = () => fireEvent.click(screen.getByRole("button", { name: "Save" }));

  it("shows the saved instructions, and saves both fields", async () => {
    const api = server();
    mount(PROFILE, api);
    expect((await field("Instructions")).value).toBe("Keep my week clear.");
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
    type(await field("Name"), " Planner ");
    type(await field("Instructions"), "Write short answers.");
    save();
    await waitFor(() => expect(screen.queryByRole("button", { name: /Sav/ })).toBeNull());
    expect(api.updateBot).toHaveBeenCalledExactlyOnceWith(BOT.slug, {
      name: "Planner",
      instructions: "Write short answers.",
    });
    expect(await screen.findByRole("heading", { name: "Planner" })).toBeTruthy();
    cleanup();
    mount(PROFILE, api);
    expect((await field("Name")).value).toBe("Planner");
    expect((await field("Instructions")).value).toBe("Write short answers.");
  });

  it("sends only the changed field, and can remove the instructions", async () => {
    const api = server();
    mount(PROFILE, api);
    type(await field("Instructions"), "");
    save();
    await waitFor(() => expect(api.updateBot).toHaveBeenCalledWith(BOT.slug, { instructions: "" }));
  });

  it.each([
    ["Name", "  ", "Enter a name."],
    ["Name", "x".repeat(81), "Use 80 characters or fewer."],
    ["Instructions", "x".repeat(4001), "Use 4,000 characters or fewer. You have 4,001."],
  ])("%s: shows an error beside the field and saves nothing", async (name, value, error) => {
    const api = server();
    mount(PROFILE, api);
    const input = await field(name);
    type(input, value);
    expect(document.getElementById(input.getAttribute("aria-describedby")!)?.textContent).toBe(error);
    save();
    if (name === "Name") fireEvent.keyDown(input, { key: "Enter" });
    expect(api.updateBot).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByText(error)).toBeNull();
  });

  it("keeps the text after a failed save, also on another tab, and tries again", async () => {
    const api = server();
    api.updateBot.mockRejectedValueOnce(new ApiError(500, "internal", "Internal error"));
    mount(PROFILE, api);
    type(await field("Instructions"), "Write short answers.");
    save();
    expect((await screen.findByRole("alert")).textContent).toBe("Could not save. Your changes are still here.");
    fireEvent.click(screen.getByRole("tab", { name: "Policy" }));
    await screen.findByText("Before it acts");
    fireEvent.click(screen.getByRole("tab", { name: "Profile" }));
    expect((await field("Instructions")).value).toBe("Write short answers.");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(api.saved.instructions).toBe("Write short answers.");
  });

  it("without a connection, a save fails at once and offers a retry", async () => {
    const api = server();
    api.updateBot.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    mount(PROFILE, api);
    type(await field("Name"), "Planner");
    act(() => onlineManager.setOnline(false));
    save();
    await screen.findByRole("button", { name: "Try again" });
    expect((await field("Name")).value).toBe("Planner");
    act(() => onlineManager.setOnline(true));
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(api.saved.name).toBe("Planner"));
  });

  it("does not show an empty field when the instructions did not load", async () => {
    const getBotSettings = vi
      .fn(async () => settings({ instructions: "Keep my week clear." }))
      .mockRejectedValueOnce(new ApiError(500, "internal", "Internal error"));
    mount(PROFILE, { getBotSettings });
    expect(await screen.findByText("Could not load the instructions")).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: "Instructions" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect((await field("Instructions")).value).toBe("Keep my week clear.");
  });
});

describe("BotPanelHost · Policy", () => {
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
    mount("/chat/chief-of-staff?panel=profile&view=computers", {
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
  mount("/chat/chief-of-staff?panel=profile&view=models", {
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
