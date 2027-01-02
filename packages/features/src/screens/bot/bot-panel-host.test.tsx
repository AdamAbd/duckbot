// @vitest-environment jsdom
import { Toaster, duckAvatarSrc } from "@duckbot/ui";
import { ApiError } from "@duckbot/data";
import {
  applyPolicyUpdate,
  presetPolicy,
  type BotSettings,
  type SetBotBrainInput,
  withAdvancedChanges,
  type BrainOverrides,
  type ModelSlots,
  type UpdatePolicyInput,
} from "@duckbot/domain";
import { onlineManager } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { BOT, MemoryNavigation, Providers, USER, fakeClient, stubDom } from "../settings/test-utils";
import { BotPanelHost } from "./bot-panel-host";

const device = vi.hoisted(() => ({ native: false }));
vi.mock("@duckbot/ui", async (original) => {
  const ui = await original<typeof import("@duckbot/ui")>();
  return {
    ...ui,
    get PLATFORM() {
      return device.native ? "native" : ui.PLATFORM;
    },
  };
});
beforeAll(stubDom);
const phone = (matches: boolean) =>
  vi.stubGlobal("matchMedia", () => ({ matches, addEventListener() {}, removeEventListener() {} }));
afterEach(() => {
  device.native = false;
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
      <Toaster />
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

  it("never offers Allow for Spend and Delete in Custom", async () => {
    mount("/chat/chief-of-staff?panel=policy&mode=custom", { getBotSettings: async () => settings() });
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
    fireEvent.click(await screen.findByRole("combobox", { name: "Run code level" }));
    const allow = within(await screen.findByRole("listbox")).getByRole("option", { name: "Allow" });
    fireEvent.pointerDown(allow);
    fireEvent.click(allow);
    expect(await screen.findByText("Choose Ask or Deny for Spend and Delete. Allow is unavailable.")).toBeTruthy();
    await waitFor(() => expect(getBotSettings.mock.calls.length).toBeGreaterThan(1));
  });

  /** A server with the real Policy rules. */
  function server(over: Partial<BotSettings> = {}) {
    let saved = settings({ paused: false, ...over });
    return {
      saved: () => saved,
      getBotSettings: vi.fn(async () => saved),
      updatePolicy: vi.fn(async (_bot: string, update: UpdatePolicyInput) => {
        saved = { ...saved, policy: applyPolicyUpdate(saved.policy, update) };
        return saved;
      }),
      updateBotSettings: vi.fn(async (_bot: string, body: Partial<BotSettings>) => (saved = { ...saved, ...body })),
      pauseBot: vi.fn(async (_bot: string, paused: boolean): Promise<object> => {
        saved = { ...saved, paused };
        return { ...BOT, status: paused ? "paused" : "active" };
      }),
    };
  }
  const POLICY = "/chat/chief-of-staff?panel=policy";
  const choose = async (label: string, option: string) => {
    fireEvent.click(await screen.findByRole("combobox", { name: label }));
    const item = within(await screen.findByRole("listbox")).getByRole("option", { name: option });
    fireEvent.pointerDown(item);
    fireEvent.click(item);
  };
  const isOn = async (name: string) => (await screen.findByRole("switch", { name })).getAttribute("aria-checked");

  it("opens Custom from the tab and from an old link, with the shared names", async () => {
    const href = mount(POLICY, server());
    fireEvent.click(await screen.findByRole("radio", { name: "Custom" }));
    await waitFor(() => expect(href.current).toBe(`${POLICY}&mode=custom`));
    cleanup();
    mount(`${POLICY}&mode=advanced`, server());
    for (const name of ["Read", "Write", "Send", "Run code", "Spend", "Delete"])
      expect(await screen.findByRole("combobox", { name: `${name} level` })).toBeTruthy();
    expect(screen.queryByText(/Deny blocks spending/)).toBeNull();
    expect(screen.getByText(/force-push, or the cancellation of a subscription/)).toBeTruthy();
  });

  it("names the Bot that gets a Policy change, and shows no preset for own levels", async () => {
    const api = server();
    mount(`${POLICY}&mode=custom`, api);
    await choose("Write level", "Deny");
    expect(await screen.findByText(`Policy saved for ${BOT.name}.`)).toBeTruthy();
    expect(api.updatePolicy).toHaveBeenCalledExactlyOnceWith(BOT.slug, { levels: { write: "deny" } });
    fireEvent.click(screen.getByRole("radio", { name: "Simple" }));
    expect(await screen.findByText(/uses the levels in Custom/)).toBeTruthy();
    expect((await screen.findByRole("radio", { name: "Ask for changes" })).getAttribute("aria-checked")).toBe("false");
  });

  it("a new Bot only reads and has no selected preset", async () => {
    mount(POLICY, server({ policy: presetPolicy("read-only") }));
    expect(await screen.findByText(`${BOT.name} only reads until you pick one.`)).toBeTruthy();
    for (const name of ["Ask for changes", "Act freely", "Ask everything"])
      expect(screen.getByRole("radio", { name }).getAttribute("aria-checked")).toBe("false");
  });

  it("a failed Policy change shows the level of the server", async () => {
    const api = server();
    api.updatePolicy.mockRejectedValueOnce(new ApiError(500, "internal", "Internal error"));
    mount(`${POLICY}&mode=custom`, api);
    await choose("Write level", "Allow");
    expect(await screen.findByText(`Could not save the Policy of ${BOT.name}. Try again.`)).toBeTruthy();
    expect(screen.getByRole("combobox", { name: "Write level" }).textContent).toContain("Ask");
  });

  it("pauses the Bot, shows the saved state again, and turns it on", async () => {
    const api = server();
    mount(POLICY, api);
    expect(await isOn("Pause this Bot")).toBe("false");
    fireEvent.click(screen.getByRole("switch", { name: "Pause this Bot" }));
    await waitFor(() => expect(api.saved().paused).toBe(true));
    cleanup();
    mount(POLICY, api);
    expect(await isOn("Pause this Bot")).toBe("true");
    fireEvent.click(screen.getByRole("switch", { name: "Pause this Bot" }));
    await waitFor(() => expect(api.saved().paused).toBe(false));
    await waitFor(async () => expect(await isOn("Pause this Bot")).toBe("false"));
  });

  it("a failed pause shows the state of the server", async () => {
    const api = server();
    api.pauseBot.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    mount(POLICY, api);
    fireEvent.click(await screen.findByRole("switch", { name: "Pause this Bot" }));
    expect(await screen.findByText(`Could not pause ${BOT.name}. Try again.`)).toBeTruthy();
    expect(await isOn("Pause this Bot")).toBe("false");
  });

  it("says which computer did not stop its Run", async () => {
    const api = server();
    api.pauseBot.mockResolvedValueOnce({ ...BOT, status: "paused", computersNotAnswered: ["Studio Mac"] });
    mount(POLICY, api);
    fireEvent.click(await screen.findByRole("switch", { name: "Pause this Bot" }));
    expect(await screen.findByText(/Studio Mac did not answer/)).toBeTruthy();
  });

  it("Runs saves each value, also when two changes come quickly", async () => {
    const api = server();
    mount(`${POLICY}&view=runs`, api);
    await choose("Runs per day", "100");
    await choose("Coding agent time limit", "60 min");
    await waitFor(() => expect(api.saved().runLimit).toEqual({ runsPerDay: 100, codingAgentMinutes: 60 }));
    fireEvent.click(screen.getByRole("button", { name: "Edit quiet hours" }));
    await choose("Quiet hours start", "21:00");
    fireEvent.click(screen.getByRole("switch", { name: "Quiet hours" }));
    fireEvent.click(screen.getByRole("switch", { name: "Heartbeat" }));
    await waitFor(() =>
      expect(api.saved().heartbeat).toEqual({
        enabled: false,
        quietHours: { start: "21:00", end: "07:00", enabled: false },
      }),
    );
  });

  it("a failed change in Runs shows the value of the server", async () => {
    const api = server();
    api.updateBotSettings.mockRejectedValueOnce(new ApiError(500, "internal", "Internal error"));
    mount(`${POLICY}&view=runs`, api);
    await choose("Runs per day", "100");
    expect(await screen.findByText("Could not save. Try again.")).toBeTruthy();
    expect(screen.getByRole("combobox", { name: "Runs per day" }).textContent).toContain("50");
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

/** A server that keeps the settings of the Bot. */
function botServer(over: Partial<BotSettings> = {}) {
  let saved = settings(over);
  const api = {
    getBotSettings: vi.fn(async () => saved),
    updateBotSettings: vi.fn(async (_bot: string, body: Partial<BotSettings>) => {
      // As the server: the other account choices stay.
      const appAccountChoices = { ...saved.appAccountChoices, ...body.appAccountChoices };
      return (saved = { ...saved, ...body, appAccountChoices });
    }),
    setBotBrain: vi.fn(async (_bot: string, { advanced: changes, ...brain }: SetBotBrainInput) => {
      const advanced = withAdvancedChanges(saved.brain.advanced, changes);
      return (saved = { ...saved, brain: Object.keys(advanced).length ? { ...brain, advanced } : brain });
    }),
  };
  return { api, saved: () => saved };
}
const REFUSED = new ApiError(500, "internal", "Internal error");
const checked = async (role: "switch" | "radio", name: string | RegExp) =>
  (await screen.findByRole(role, { name })).getAttribute("aria-checked");

describe("BotPanelHost · Models", () => {
  const model = (vendor: "openai" | "anthropic", id: string) => ({ vendor, model: id });
  const entry = (vendor: "openai" | "anthropic", label: string, id: string) => ({
    vendor,
    label,
    baseUrl: null,
    models: [{ id, enabled: true }],
    hasKey: true,
    keyHint: null,
    usedBySlots: [],
    createdAt: BOT.createdAt,
  });
  const defaults: ModelSlots = {
    main: { model: model("openai", "gpt-5.5"), effort: "high" },
    background: null,
    backup: null,
  };
  const OPUS = { model: model("anthropic", "claude-opus-5-5"), effort: "medium" as const };
  function open(brain: BrainOverrides = {}, methods: object = {}) {
    const server = botServer({ brain });
    const href = mount(`${PROFILE}&view=models`, {
      ...server.api,
      getModelSlots: async () => defaults,
      listVendors: async () => [
        entry("openai", "OpenAI", "gpt-5.5"),
        entry("anthropic", "Anthropic", "claude-opus-5-5"),
      ],
      getComputers: async () => ({
        desktops: [],
        computer: { hasKey: false, status: "none", computer: null, agents: [], checkedAt: null },
      }),
      ...methods,
    });
    return { ...server, href };
  }
  const card = (name: RegExp) => screen.findByRole("button", { name });
  const openPicker = async (name: string) => {
    fireEvent.click(await card(new RegExp(`^${name}`)));
    return within(await screen.findByRole("dialog", { name }));
  };
  const models = (picker: ReturnType<typeof within>, name: string) =>
    within(picker.getByRole("radiogroup", { name })).getAllByRole("radio");

  it("shows the three cards, with the Models of Settings as `Default`", async () => {
    open({ backup: OPUS });
    expect(await screen.findByText(`What ${BOT.name} thinks with`)).toBeTruthy();
    expect((await card(/^Main model/)).textContent).toMatch(/Chat and main work\..*GPT-5\.5.*Default/);
    expect((await card(/^Background model/)).textContent).toMatch(/Same as main.*Default/);
    expect((await card(/^Backup model/)).textContent).toMatch(/Opus 5\.5.*Medium/);
  });

  it("has `Default` first in each picker, and it removes the own choice", async () => {
    const { api, saved } = open({ main: OPUS, background: OPUS, backup: OPUS });
    for (const name of ["Main model", "Background model", "Backup model"]) {
      const picker = await openPicker(name);
      const [first] = models(picker, name);
      expect(first!.textContent).toBe("Default");
      fireEvent.click(first!);
      await waitFor(() => expect(first!.getAttribute("aria-checked")).toBe("true"));
      fireEvent.keyDown(document.activeElement!, { key: "Escape" });
      await waitFor(() => expect(screen.queryByRole("dialog", { name })).toBeNull());
    }
    expect(api.setBotBrain).toHaveBeenCalledTimes(3);
    expect(saved().brain).toEqual({});
  });

  it("saves a Model and its Effort in two quick steps, only for this Bot", async () => {
    const { api, saved } = open();
    const picker = await openPicker("Main model");
    fireEvent.click(picker.getByRole("radio", { name: "Anthropic" }));
    fireEvent.click(picker.getByRole("radio", { name: /Opus 5\.5/ }));
    fireEvent.click(await picker.findByRole("radio", { name: "Low" }));
    await waitFor(() => expect(saved().brain).toEqual({ main: { ...OPUS, effort: "low" } }));
    expect(api.setBotBrain).toHaveBeenCalledTimes(2);
  });

  it("saves Fast only for this Bot, and shows it on the card", async () => {
    const { saved } = open({ main: OPUS });
    const picker = await openPicker("Main model");
    fireEvent.click(within(picker.getByRole("radiogroup", { name: "Main model speed" })).getByText("Fast"));
    await waitFor(() => expect(saved().brain).toEqual({ main: { ...OPUS, speed: "fast" } }));
    expect((await card(/^Main model/)).textContent).toMatch(/Opus 5\.5.*Medium.*Fast/);
  });

  it("shows the favorites of the account", async () => {
    const { api } = open({}, { getModelFavorites: async () => [OPUS.model] });
    const picker = await openPicker("Backup model");
    fireEvent.click(picker.getByRole("radio", { name: "Favorites" }));
    await waitFor(() =>
      expect(models(picker, "Backup model").map((r) => r.textContent)).toEqual(["Default", "Opus 5.5"]),
    );
    expect(api.setBotBrain).not.toHaveBeenCalled();
  });

  it("shows only the Effort levels of the Model of this Bot", async () => {
    open({ main: { model: model("openai", "gpt-5.5-pro"), effort: "low" } });
    expect((await card(/^Main model/)).textContent).toContain("Medium");
    const picker = await openPicker("Main model");
    const levels = within(picker.getByRole("radiogroup", { name: "Main model effort" })).getAllByRole("radio");
    expect(levels.map((r) => r.getAttribute("aria-label"))).toEqual(["Medium", "High", "Extra"]);
  });

  it("does not lose a choice while an earlier save waits", async () => {
    let answer = () => {};
    const { api, saved } = open();
    const save = api.setBotBrain.getMockImplementation()!;
    api.setBotBrain.mockImplementationOnce(async (bot, brain) => {
      await new Promise<void>((resolve) => (answer = resolve));
      return save(bot, brain);
    });
    for (const name of ["Main model", "Backup model"]) {
      const picker = await openPicker(name);
      fireEvent.click(picker.getByRole("radio", { name: "Anthropic" }));
      fireEvent.click(picker.getByRole("radio", { name: /Opus 5\.5/ }));
      fireEvent.keyDown(document.activeElement!, { key: "Escape" });
      await waitFor(() => expect(screen.queryByRole("dialog", { name })).toBeNull());
    }
    await waitFor(() => expect(api.setBotBrain).toHaveBeenCalledTimes(1));
    answer();
    await waitFor(() => expect(saved().brain).toEqual({ main: OPUS, backup: OPUS }));
  });

  it("a failed change shows the saved Model and an error", async () => {
    const { api, saved } = open({ main: OPUS });
    api.setBotBrain.mockRejectedValueOnce(REFUSED);
    const picker = await openPicker("Main model");
    fireEvent.click(models(picker, "Main model")[0]!);
    expect(await picker.findByText("Internal error")).toBeTruthy();
    expect(models(picker, "Main model")[1]!.getAttribute("aria-checked")).toBe("true");
    expect(saved().brain).toEqual({ main: OPUS });
  });

  it("keeps the stop date and replacement short on Android cards", async () => {
    device.native = true;
    phone(true);
    open({ main: { model: model("openai", "gpt-5-mini"), effort: "low" } });
    expect((await card(/^Main model/)).textContent).toContain("Stopped 11 Dec 2026. Use GPT-6.1 Terra.");
  });

  describe("Advanced (#211)", () => {
    afterEach(() => void vi.useRealTimers());
    const jev = (version: string) => ({ model: { vendor: "openrouter" as const, model: `typesafe/jev-${version}` } });
    const openrouter = {
      ...entry("openai", "OpenRouter", ""),
      vendor: "openrouter",
      models: ["1.16", "1.13"].map((v) => ({ id: jev(v).model.model, enabled: true, type: "decision" })),
    };
    const openAdvanced = (
      brain: BrainOverrides = {},
      global: ModelSlots = { ...defaults, advanced: { decision: jev("1.16") } },
    ) => open(brain, { getModelSlots: async () => global, listVendors: async () => [openrouter] });
    const NAME = "Decision model";

    it("puts the explanation under Advanced and Default before the providers on Android", async () => {
      device.native = true;
      phone(true);
      openAdvanced();
      const decision = await card(/^Decision model/);
      const text = document.body.textContent!;
      expect.soft(text.indexOf("Default uses your choice in Settings.")).toBeGreaterThan(text.indexOf("Advanced"));
      fireEvent.click(decision);
      const add = await screen.findByRole("button", { name: "Add a provider" });
      const choice = screen.getByRole("radio", { name: /Default.*Jev/ });
      expect(choice.compareDocumentPosition(add) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it("is an open list that shows the choice in Settings, the own one, or `None`", async () => {
      openAdvanced();
      expect((await card(/^Decision model/)).textContent).toMatch(/Picks who replies in a Group\..*Jev 1\.16.*Default/);
      expect(screen.queryByRole("button", { name: /^Advanced/ })).toBeNull();
      const text = document.body.textContent!;
      expect(text.indexOf("Default uses your choice in Settings.")).toBeGreaterThan(text.indexOf("Advanced"));
      cleanup();
      openAdvanced({ advanced: { decision: jev("1.13") } });
      expect((await card(/^Decision model/)).textContent).toMatch(/Jev 1\.13$/);
      cleanup();
      openAdvanced({ advanced: { decision: null } });
      expect((await card(/^Decision model/)).textContent).toMatch(/None$/);
    });

    it("overrides Workers AI with Vercel for one Bot and leaves the global Model first", async () => {
      const cf = { vendor: "workers-ai", model: "@cf/black-forest-labs/flux-1-schnell" } as const;
      const vercel = { vendor: "vercel-ai-gateway", model: "openai/gpt-image-2" } as const;
      const { api } = open(
        {},
        {
          getModelSlots: async () => ({ ...defaults, advanced: { image: { model: cf } } }),
          listVendors: async () => [
            { ...entry("openai", "Workers AI", cf.model), vendor: cf.vendor },
            { ...entry("openai", "Vercel AI Gateway", vercel.model), vendor: vercel.vendor },
          ],
        },
      );
      const picker = await openPicker("Image model");
      expect(models(picker, "Image model")[0]?.textContent).toBe("DefaultFLUX.1 Schnell");
      fireEvent.click(picker.getByRole("radio", { name: "Vercel AI Gateway" }));
      fireEvent.click(picker.getByRole("radio", { name: /GPT Image 2/ }));
      await waitFor(() =>
        expect(api.setBotBrain).toHaveBeenLastCalledWith(BOT.slug, { advanced: { image: { model: vercel } } }),
      );
    });

    it("selects a Model, `None` and `Default` for this Bot only", async () => {
      const { api } = openAdvanced({ main: OPUS });
      const picker = await openPicker(NAME);
      expect(models(picker, NAME).map((r) => r.textContent)).toEqual([
        "DefaultJev 1.16",
        "None",
        "Jev 1.13",
        "Jev 1.16",
      ]);
      expect(models(picker, NAME)[0]!.getAttribute("aria-checked")).toBe("true");
      expect(picker.getByRole("radiogroup", { name: NAME }).textContent).toContain("DefaultJev 1.16NoneOpenRouter");
      for (const [index, decision] of [
        [2, jev("1.13")],
        [1, null],
        [0, "default"],
      ] as const) {
        fireEvent.click(models(picker, NAME)[index]!);
        await waitFor(() =>
          expect(api.setBotBrain).toHaveBeenLastCalledWith(BOT.slug, { main: OPUS, advanced: { decision } }),
        );
        await waitFor(() => expect(models(picker, NAME)[index]!.getAttribute("aria-checked")).toBe("true"));
      }
    });

    it("tells when the Speech Model stops, the own one and the one from Settings (#268)", async () => {
      vi.setSystemTime("2026-12-29T12:00:00Z");
      const speech = { model: { vendor: "openai" as const, model: "tts-1" } };
      const stops = /Stops on 6 January 2027\. Choose ElevenLabs\./;
      openAdvanced({ advanced: { speech } });
      expect((await card(/^Speech model/)).textContent).toMatch(stops);
      cleanup();
      openAdvanced({}, { ...defaults, advanced: { speech } });
      expect((await card(/^Speech model/)).textContent).toMatch(stops);
      const picker = await openPicker("Speech model");
      expect(picker.getByText("Stops on 6 January 2027")).toBeTruthy();
      expect(models(picker, "Speech model").map((r) => r.textContent)).toEqual(["Defaulttts-1", "None"]);
      cleanup();
      // This Bot does not use the Model of Settings.
      openAdvanced({ advanced: { speech: null } }, { ...defaults, advanced: { speech } });
      expect((await card(/^Speech model/)).textContent).toContain("Reads answers aloud.");
    });

    it("opens the same list on a phone", async () => {
      phone(true);
      const { api } = openAdvanced();
      const picker = await openPicker(NAME);
      expect(models(picker, NAME)[0]!.textContent).toBe("DefaultJev 1.16");
      fireEvent.click(models(picker, NAME)[2]!);
      await waitFor(() =>
        expect(api.setBotBrain).toHaveBeenLastCalledWith(BOT.slug, { advanced: { decision: jev("1.13") } }),
      );
    });

    it("counts the own Advanced Models in the profile of the Bot", async () => {
      mount(PROFILE, { getBotSettings: async () => settings({ brain: { main: OPUS, advanced: { decision: null } } }) });
      expect(await screen.findByText("2 own models")).toBeTruthy();
    });

    it("does not offer the Decision Model when nobody saved one", async () => {
      openAdvanced({}, defaults);
      expect((await card(/^Image model/)).textContent).toMatch(/Not set$/);
      expect(screen.queryByText(NAME)).toBeNull();
    });

    it("has no `None` when Settings has no Model: `Default` is the same", async () => {
      openAdvanced({ advanced: { decision: jev("1.13") } }, defaults);
      const picker = await openPicker(NAME);
      expect(models(picker, NAME).map((r) => r.textContent)).toEqual(["DefaultNot set", "Jev 1.13", "Jev 1.16"]);
    });

    it("does not send the Advanced Models when another Model changes", async () => {
      const { api } = openAdvanced({ backup: OPUS, advanced: { decision: jev("1.13") } });
      const picker = await openPicker("Backup model");
      fireEvent.click(models(picker, "Backup model")[0]!);
      await waitFor(() => expect(api.setBotBrain).toHaveBeenLastCalledWith(BOT.slug, {}));
    });
  });

  it("offers Coding Agents only in Main model, with `Default` before them, and links to Computers", async () => {
    const codexAgent = { agent: "codex", installed: true, login: "signed_in", authMethods: [] };
    const mac = { id: "dsk_1", name: "Test Mac", presence: "offline", folders: [], agents: [codexAgent] };
    const { saved, href } = open(
      {},
      {
        getComputers: async () => ({
          desktops: [mac],
          computer: { hasKey: false, status: "none", computer: null, agents: [], checkedAt: null },
        }),
      },
    );
    let picker = await openPicker("Main model");
    fireEvent.click(await picker.findByRole("radio", { name: "Codex on Test Mac, Offline" }));
    const [first, codex] = models(picker, "Main model");
    expect(first!.textContent).toBe("Default");
    fireEvent.click(codex!);
    await waitFor(() => expect(saved().brain).toEqual({ agent: "codex", agentComputer: "dsk_1" }));
    expect((await card(/^Main model/)).textContent).toMatch(/Codex.*Test Mac.*Offline/);
    fireEvent.click(models(picker, "Main model")[0]!);
    await waitFor(() => expect(saved().brain).toEqual({}));
    fireEvent.click(models(picker, "Main model")[1]!);
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Main model" })).toBeNull());
    picker = await openPicker("Backup model");
    expect(picker.queryByRole("radio", { name: "Codex" })).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: "Open Computers" }));
    await waitFor(() => expect(href.current).toBe(`${PROFILE}&view=computers`));
  });
});

describe("BotPanelHost · Apps", () => {
  const app = (toolkit: string, name: string, over: object = {}) => ({
    toolkit,
    name,
    status: "connected",
    accountLabel: "Work",
    connectedAt: BOT.createdAt,
    updatedAt: BOT.createdAt,
    ...over,
  });
  function open(over: Partial<BotSettings> = {}, methods: object = {}) {
    const server = botServer(over);
    const href = mount(`${PROFILE}&view=apps`, {
      ...server.api,
      listApps: async () => ({
        configured: true,
        catalog: [],
        connections: [app("gmail", "Gmail"), app("slack", "Slack"), app("github", "GitHub", { status: "expired" })],
      }),
      listMcpServers: async () => [{ id: "mcp_1", name: "Notes" }],
      ...methods,
    });
    return { ...server, href };
  }

  it("has one switch for each App and custom MCP server, and changes only this Bot", async () => {
    const { api, saved } = open({ disabledApps: ["slack"] });
    expect(await checked("switch", "Gmail")).toBe("true");
    expect(await checked("switch", "Slack")).toBe("false");
    // Two quick changes: the second one keeps the first.
    fireEvent.click(screen.getByRole("switch", { name: "Gmail" }));
    fireEvent.click(screen.getByRole("switch", { name: "Slack" }));
    fireEvent.click(screen.getByRole("switch", { name: "Notes" }));
    await waitFor(() => expect(api.updateBotSettings).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(saved()).toMatchObject({ disabledApps: ["gmail"], disabledMcpServers: ["mcp_1"] }));
    expect(await checked("switch", "Gmail")).toBe("false");
    expect(await checked("switch", "Slack")).toBe("true");
  });

  describe("accounts of one App (#234)", () => {
    const account = (id: string, over: object = {}) => ({
      id,
      name: null,
      identity: `${id}@example.com`,
      status: "connected",
      onForBots: false,
      connectedAt: BOT.createdAt,
      updatedAt: BOT.createdAt,
      ...over,
    });
    const work = account("a", { name: "Work", onForBots: true });
    const personal = account("b", { name: "Personal" });
    const withAccounts = (accounts: object[], over: Partial<BotSettings> = {}) =>
      open(over, {
        listApps: async () => ({
          configured: true,
          catalog: [{ toolkit: "gmail", name: "Gmail", description: "Find, draft and send email." }],
          connections: [app("gmail", "Gmail", { accounts })],
        }),
      });
    const toggle = async (name: string) => fireEvent.click(await screen.findByRole("switch", { name }));

    it("opens from the list, changes one account, and goes back to the list", async () => {
      const { api, saved, href } = withAccounts([work, personal]);
      expect(await screen.findByText("Work")).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Accounts of Gmail" }));
      expect(href.current).toBe(`${PROFILE}&view=apps&botApp=gmail`);
      expect(await screen.findByText("Find, draft and send email.")).toBeTruthy();
      expect(screen.getByText("Chief of Staff uses Work only. Personal stays connected.")).toBeTruthy();
      expect(await checked("switch", "Work")).toBe("true");
      expect(await checked("switch", "Personal")).toBe("false");
      await toggle("Personal");
      await waitFor(() =>
        expect(api.updateBotSettings).toHaveBeenCalledExactlyOnceWith(BOT.slug, { appAccountChoices: { b: true } }),
      );
      expect(await screen.findByText("When it is not clear, the Bot asks which account to use.")).toBeTruthy();
      await toggle("Work");
      await waitFor(() => expect(saved().appAccountChoices).toEqual({ a: false, b: true }));
      fireEvent.click(screen.getByRole("button", { name: "Back" }));
      expect(href.current).toBe(`${PROFILE}&view=apps`);
      expect(await screen.findByText("Personal")).toBeTruthy();
      expect(screen.queryByText("Work")).toBeNull();
    });

    it("the App switch turns off the account switches, and their values come back", async () => {
      const { saved, href } = withAccounts([work, personal], { appAccountChoices: { b: true } });
      fireEvent.click(await screen.findByRole("button", { name: "Accounts of Gmail" }));
      await toggle("Gmail");
      expect(await screen.findByText("Chief of Staff cannot use Gmail. Your accounts stay connected.")).toBeTruthy();
      for (const name of ["Work", "Personal"]) {
        expect(await checked("switch", name)).toBe("false");
        expect(screen.getByRole<HTMLButtonElement>("switch", { name }).disabled).toBe(true);
        await toggle(name);
      }
      await waitFor(() => expect(saved().disabledApps).toEqual(["gmail"]));
      expect(saved().appAccountChoices).toEqual({ b: true });
      await toggle("Gmail");
      for (const name of ["Work", "Personal"]) expect(await checked("switch", name)).toBe("true");
      fireEvent.click(screen.getByRole("button", { name: /Manage accounts/ }));
      // Settings has its own `app`, so the page below stays when it closes.
      expect(href.current).toBe(`${PROFILE}&view=apps&botApp=gmail&settings=apps&app=gmail`);
    });

    it("asks for a sign-in only for the account that expired", async () => {
      const expired = { ...personal, status: "needs-sign-in" };
      const { href } = withAccounts([work, expired], { appAccountChoices: { b: true } });
      // The other account works, so the list has the switch.
      expect(await checked("switch", "Gmail")).toBe("true");
      fireEvent.click(screen.getByRole("button", { name: "Accounts of Gmail" }));
      expect(await screen.findByText("Chief of Staff uses Work until you sign in again.")).toBeTruthy();
      expect(screen.queryByRole("switch", { name: "Personal" })).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Sign in to Gmail as Personal" }));
      expect(href.current).toContain("settings=apps");
    });

    it("does not say that an expired account stays connected", async () => {
      withAccounts([work, { ...personal, status: "needs-sign-in" }]);
      fireEvent.click(await screen.findByRole("button", { name: "Accounts of Gmail" }));
      expect(await screen.findByText("Chief of Staff uses Work only.")).toBeTruthy();
    });

    it.each([
      ["the one account", [work], { a: true }, false],
      ["no account when there are two, and opens the page", [work, personal], {}, true],
    ])("the switch in the list of a copied Bot turns on %s", async (_name, accounts, added, opens) => {
      const none = { "*": false };
      const { saved, href } = withAccounts(accounts, { appAccountChoices: none });
      expect(await checked("switch", "Gmail")).toBe("false");
      await toggle("Gmail");
      await waitFor(() => expect(href.current.includes("botApp=gmail")).toBe(opens));
      await waitFor(() => expect(saved().appAccountChoices).toEqual({ ...none, ...added }));
      if (opens)
        expect(await screen.findByText("Chief of Staff cannot use Gmail until you turn on an account.")).toBeTruthy();
      else await waitFor(async () => expect(await checked("switch", "Gmail")).toBe("true"));
    });

    it("turns on a custom MCP server for a copied Bot", async () => {
      const { api } = withAccounts([work], { appAccountChoices: { "*": false } });
      expect(await checked("switch", "Notes")).toBe("false");
      await toggle("Notes");
      await waitFor(() =>
        expect(api.updateBotSettings).toHaveBeenCalledExactlyOnceWith(BOT.slug, {
          disabledMcpServers: [],
          appAccountChoices: { mcp_1: true },
        }),
      );
      expect(await checked("switch", "Notes")).toBe("true");
    });

    it("sends the User to Settings for an App without accounts", async () => {
      const server = botServer();
      const href = mount(`${PROFILE}&view=apps&botApp=nope`, server.api);
      fireEvent.click(await screen.findByRole("button", { name: "Open in Settings" }));
      expect(href.current).toContain("&app=nope");
      expect(href.current).toContain("settings=apps");
    });
  });

  describe("an App with accounts through Composio and MCP (#238)", () => {
    const account = { identity: null, connectedAt: "2026-12-29T09:00:00.000Z" };
    const notion = (id: string, name: string, onForBots: boolean) => ({
      id,
      name: "Notion",
      app: "notion",
      status: "connected",
      signedIn: true,
      tools: [],
      account: {
        ...account,
        id: `acc_${id}`,
        name,
        onForBots,
      },
    });
    const both = (view = "", settings: object = {}, api: object = {}) => {
      const composio = { ...account, id: "acc_c", name: "Old", status: "connected", onForBots: true };
      const server = botServer(settings);
      const listApps = async () => ({
        configured: true,
        catalog: [],
        connections: [{ ...app("notion", "Notion"), accounts: [composio] }],
      });
      const listMcpServers = async () => [notion("mcp_1", "Work", false), notion("mcp_2", "Home", false)];
      mount(`${PROFILE}&view=apps${view}`, { ...server.api, listApps, listMcpServers, ...api });
      return server;
    };

    it("is one row, and its switch turns off each account", async () => {
      const { saved } = both("", { appAccountChoices: { mcp_1: true } });
      expect(await screen.findByText("Old, Work")).toBeTruthy();
      expect(screen.getAllByRole("switch", { name: "Notion" })).toHaveLength(1);
      fireEvent.click(screen.getByRole("switch", { name: "Notion" }));
      await waitFor(() =>
        expect(saved()).toMatchObject({ disabledApps: ["notion"], disabledMcpServers: ["mcp_1", "mcp_2"] }),
      );
      fireEvent.click(screen.getByRole("switch", { name: "Notion" }));
      await waitFor(() => expect(saved()).toMatchObject({ disabledApps: [], disabledMcpServers: [] }));
      // The choices of the User stay.
      expect(saved().appAccountChoices).toEqual({ mcp_1: true });
    });

    it("changes nothing while the MCP accounts are not known", async () => {
      const listMcpServers = async () => {
        throw REFUSED;
      };
      const { saved } = both("", {}, { listMcpServers });
      const app = await screen.findByRole<HTMLButtonElement>("switch", { name: "Notion" });
      expect(app.disabled || app.getAttribute("aria-disabled") === "true").toBe(true);
      expect(saved()?.disabledApps ?? []).toEqual([]);
      cleanup();
      both("&botApp=notion", {}, { listMcpServers });
      expect(await screen.findByRole("button", { name: /Try again|Retry/ })).toBeTruthy();
      expect(screen.queryByRole("switch", { name: "Notion" })).toBeNull();
    });

    it("has one switch for each account, by the ID of its server", async () => {
      const { saved } = both("&botApp=notion");
      expect(await checked("switch", "Old")).toBe("true");
      expect(await checked("switch", "Work")).toBe("false");
      fireEvent.click(screen.getByRole("switch", { name: "Work" }));
      await waitFor(() => expect(saved().appAccountChoices).toEqual({ mcp_1: true }));
      expect(await checked("switch", "Home")).toBe("false");
    });

    it("turns on only the selected account when a part of the App was off before", async () => {
      const { saved } = both("&botApp=notion", { disabledApps: ["notion"], appAccountChoices: { mcp_1: true } });
      expect(await checked("switch", "Work")).toBe("true");
      expect(await checked("switch", "Old")).toBe("false");
      fireEvent.click(screen.getByRole("switch", { name: "Old" }));
      await waitFor(() => expect(saved().disabledApps).toEqual([]));
      expect(saved().appAccountChoices).toEqual({ mcp_1: true, acc_c: true });
    });
  });

  it("without a connection, quick changes return to the saved choices, also after the panel closes", async () => {
    const { api, href } = open();
    expect(await checked("switch", "Gmail")).toBe("true");
    act(() => onlineManager.setOnline(false));
    api.updateBotSettings.mockRejectedValue(new TypeError("Failed to fetch"));
    api.getBotSettings.mockRejectedValue(new TypeError("Failed to fetch"));
    fireEvent.click(screen.getByRole("switch", { name: "Gmail" }));
    fireEvent.click(screen.getByRole("switch", { name: "Slack" }));
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    await waitFor(() => expect(href.current).toBe(PROFILE));
    await waitFor(() => expect(api.updateBotSettings).toHaveBeenCalledTimes(2));
    fireEvent.click(await screen.findByRole("button", { name: /^Apps/ }));
    await waitFor(async () => expect(await checked("switch", "Gmail")).toBe("true"));
    expect(await checked("switch", "Slack")).toBe("true");
  });

  it("opens the page of an App that needs a new sign-in", async () => {
    const { href } = open();
    fireEvent.click(await screen.findByRole("button", { name: "Sign in to GitHub" }));
    await waitFor(() => expect(href.current).toBe(`${PROFILE}&view=apps&settings=apps&app=github`));
  });

  it("a failed change returns to the saved choice", async () => {
    const { api } = open();
    api.updateBotSettings.mockRejectedValue(REFUSED);
    for (const name of ["Gmail", "Notes"]) {
      fireEvent.click(await screen.findByRole("switch", { name }));
      expect(await screen.findByText("Internal error")).toBeTruthy();
      await waitFor(async () => expect(await checked("switch", name)).toBe("true"));
    }
  });

  it("says when the MCP servers did not load", async () => {
    const listMcpServers = vi.fn(async () => [{ id: "mcp_1", name: "Notes" }]).mockRejectedValueOnce(REFUSED);
    open({}, { listMcpServers });
    expect(await screen.findByText("Could not load your MCP servers")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("switch", { name: "Notes" })).toBeTruthy();
  });
});

describe("BotPanelHost · Skills", () => {
  const skill = (slug: string, name: string, repo: string) => ({
    slug,
    name,
    repo,
    source: "github" as const,
    path: "weekly",
    description: "Text",
    commitSha: "a",
  });
  function open(over: Partial<BotSettings> = {}) {
    const server = botServer(over);
    mount(`${PROFILE}&view=skills`, {
      ...server.api,
      listSkills: async () => [
        skill("weekly-report", "Weekly report", "acme/skills"),
        skill("pr-review", "Pull request review", "northwind/tools"),
      ],
      checkSkills: async () => ({
        updates: [{ slug: "weekly-report", fromCommitSha: "a", toCommitSha: "b", version: null }],
        missing: [],
      }),
    });
    return server;
  }

  it("keeps a replacement for a reviewed Skill off and explains why", async () => {
    const approved = {
      ...skill("weekly-report", "Weekly report", "acme/skills"),
      commitSha: "b",
    };
    const { api } = open({ copy: { apps: [], skills: [], approvedSkills: [approved] } });
    expect(await checked("switch", "Weekly report")).toBe("false");
    expect(screen.getByText("Off · The installed version differs from the version you reviewed.")).toBeTruthy();
    fireEvent.click(screen.getByRole("switch", { name: "Weekly report" }));
    expect(api.updateBotSettings).not.toHaveBeenCalled();
  });

  it("shows the name and the publisher of each Skill, with one switch", async () => {
    const { saved } = open({ disabledSkills: ["pr-review"] });
    expect(await screen.findByText("By acme · Update ready")).toBeTruthy();
    expect(screen.getByText("By northwind")).toBeTruthy();
    expect(screen.queryByText("Text")).toBeNull();
    expect(await checked("switch", "Pull request review")).toBe("false");
    fireEvent.click(screen.getByRole("switch", { name: "Weekly report" }));
    fireEvent.click(screen.getByRole("switch", { name: "Pull request review" }));
    await waitFor(() => expect(saved().disabledSkills).toEqual(["weekly-report"]));
  });

  it("a failed change returns to the saved choice", async () => {
    const { api } = open();
    api.updateBotSettings.mockRejectedValueOnce(REFUSED);
    fireEvent.click(await screen.findByRole("switch", { name: "Weekly report" }));
    expect(await screen.findByText("Internal error")).toBeTruthy();
    await waitFor(async () => expect(await checked("switch", "Weekly report")).toBe("true"));
  });
});

describe("BotPanelHost · Computers", () => {
  const ID = "dsk_0123456789abcdefghijklmnop";
  const APP = "/Users/sam/Code/app";
  const SITE = "/Users/sam/Code/site";
  function open(over: Partial<BotSettings> = {}, paths = [APP, SITE]) {
    const server = botServer({ execution: "desktop", desktopId: ID, ...over });
    const getComputers = vi.fn(async () => ({
      desktops: [
        {
          id: ID,
          name: "Test Mac",
          platform: "macos",
          appVersion: "0.1.0",
          presence: "online",
          pairedAt: BOT.createdAt,
          lastSeenAt: BOT.createdAt,
          folders: paths.map((path) => ({ path, name: path.split("/").at(-1) })),
          foldersUpdatedAt: BOT.createdAt,
          agents: [],
          agentsCheckedAt: null,
          activeRuns: 0,
        },
      ],
      computer: {
        hasKey: true,
        status: "paused",
        computer: { id: "cmp_1", name: "box", autoPauseMinutes: 30, createdAt: BOT.createdAt },
        agents: [],
        checkedAt: null,
      },
    }));
    const getModelSlots = async () => ({ main: null, background: null, backup: null });
    mount(`${PROFILE}&view=computers`, { ...server.api, getComputers, getModelSlots });
    return { ...server, getComputers };
  }
  const folders = async () => within(await screen.findByRole("group", { name: "Folders" }));
  /** The text of the folder that has `Starts here`. */
  const startsAt = async () => (await folders()).getAllByText("Starts here").map((e) => e.parentElement!.textContent);

  it("shows the computer with its state, and all allowed folders with one start folder", async () => {
    open({ workingFolder: SITE });
    expect(await checked("radio", "Test Mac")).toBe("true");
    expect(screen.getByText("Online")).toBeTruthy();
    expect(screen.getByText("Cloud computer · Paused")).toBeTruthy();
    expect((await folders()).getAllByRole("radio").map((r) => r.getAttribute("aria-label"))).toEqual([
      "Private folder",
      "~/Code/app",
      "~/Code/site",
    ]);
    expect(await startsAt()).toEqual(["~/Code/siteStarts here"]);
    // Only the Desktop app can allow a folder.
    expect(screen.queryByRole("button", { name: "Add folder" })).toBeNull();
  });

  it("changes the start folder, and the private folder is the choice without a project", async () => {
    const { api } = open();
    expect(await startsAt()).toEqual(["Private folderStarts here"]);
    fireEvent.click(await screen.findByRole("radio", { name: "~/Code/app" }));
    await waitFor(async () => expect(await startsAt()).toEqual(["~/Code/appStarts here"]));
    expect(api.updateBotSettings).toHaveBeenLastCalledWith(BOT.slug, { desktopId: ID, workingFolder: APP });
    fireEvent.click(screen.getByRole("radio", { name: "Private folder" }));
    await waitFor(() =>
      expect(api.updateBotSettings).toHaveBeenLastCalledWith(BOT.slug, { desktopId: ID, workingFolder: null }),
    );
  });

  it("a refused folder returns to the saved one and reads the folders again", async () => {
    const { api, getComputers } = open({ workingFolder: SITE });
    api.updateBotSettings.mockRejectedValueOnce(new ApiError(409, "conflict", "This folder is not allowed."));
    fireEvent.click(await screen.findByRole("radio", { name: "~/Code/app" }));
    expect(await screen.findByText("This folder is not allowed.")).toBeTruthy();
    expect(await startsAt()).toEqual(["~/Code/siteStarts here"]);
    await waitFor(() => expect(getComputers).toHaveBeenCalledTimes(2));
  });

  it("keeps a saved folder that the Desktop does not allow now, but the User cannot select it", async () => {
    const { api } = open({ workingFolder: "/Users/sam/Code/old" });
    expect(await screen.findByText(/Test Mac does not allow ~\/Code\/old now/)).toBeTruthy();
    const old = screen.getByRole("radio", { name: "~/Code/old" });
    expect(old.getAttribute("aria-disabled") ?? old.getAttribute("data-disabled")).not.toBeNull();
    expect((await folders()).queryByText("Starts here")).toBeNull();
    fireEvent.click(old);
    expect(api.updateBotSettings).not.toHaveBeenCalled();
  });

  it("selects the folder of the Coding Agent on its own Desktop, without a change of `Runs on` (#208)", async () => {
    const { api } = open({
      execution: "cloud",
      desktopId: null,
      brain: { agent: "codex", agentComputer: ID },
      projectFolders: { [ID]: SITE },
    });
    expect(await screen.findByText("Codex chat runs on Test Mac. Change it in Models.")).toBeTruthy();
    const list = within(screen.getByRole("group", { name: "Folders on Test Mac" }));
    expect(list.getByText("Starts here").parentElement!.textContent).toBe("~/Code/siteStarts here");
    const saved = (folder: string | null) =>
      waitFor(() =>
        expect(api.updateBotSettings).toHaveBeenLastCalledWith(BOT.slug, { projectFolder: { desktopId: ID, folder } }),
      );
    fireEvent.click(screen.getByRole("button", { name: "Start a new coding task" }));
    await saved(SITE);
    fireEvent.click(list.getByRole("radio", { name: "Private folder" }));
    await saved(null);
  });

  it("a failed change of the computer returns to the saved one", async () => {
    const { api } = open();
    api.updateBotSettings.mockRejectedValueOnce(REFUSED);
    fireEvent.click(await screen.findByRole("radio", { name: "Duck Bot cloud" }));
    expect(await screen.findByText("Internal error")).toBeTruthy();
    expect(await checked("radio", "Test Mac")).toBe("true");
  });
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
