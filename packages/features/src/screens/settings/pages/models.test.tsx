// @vitest-environment jsdom
import {
  withFavorite,
  type ModelRef,
  type ModelSlots,
  type SetModelFavoriteInput,
  type VendorEntry,
} from "@duckbot/domain";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { SettingsHost } from "../settings-host";
import { BOT, MemoryNavigation, NOW, Providers, USER, fakeClient, stubDom } from "../test-utils";

beforeAll(stubDom);

const media = window.matchMedia;
const width = { phone: false };
beforeEach(() => {
  width.phone = false;
  window.matchMedia = ((query: string) => ({
    ...media?.(query),
    matches: width.phone,
    addEventListener() {},
    removeEventListener() {},
  })) as unknown as typeof window.matchMedia;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const vendor = (v: Partial<VendorEntry> & Pick<VendorEntry, "vendor" | "label">): VendorEntry => ({
  baseUrl: null,
  models: [],
  hasKey: true,
  keyHint: "••••0001",
  usedBySlots: [],
  createdAt: NOW,
  ...v,
});
const OPENAI = vendor({
  vendor: "openai",
  label: "OpenAI",
  models: [
    { id: "gpt-5.5", enabled: true },
    { id: "gpt-4.5", enabled: true },
    { id: "gpt-5.4-pro", enabled: false },
  ],
});
const ANTHROPIC = vendor({
  vendor: "anthropic",
  label: "Anthropic",
  models: [{ id: "claude-opus-5-5", enabled: true }],
});
const CODEX = { agent: "codex", installed: true, login: "signed_in", authMethods: ["local_login"] };
const desktop = (id: string, name: string, more: object = {}) => ({
  id,
  name,
  platform: "macos",
  appVersion: null,
  presence: "online",
  pairedAt: NOW,
  lastSeenAt: NOW,
  folders: [],
  foldersUpdatedAt: null,
  agents: [CODEX],
  agentsCheckedAt: NOW,
  activeRuns: 0,
  ...more,
});
const MAC = desktop("dsk_mac", "MacBook Pro", { color: "violet" });
const BOX = {
  account: "PRIMARY",
  hasKey: true,
  status: "running",
  computer: { id: "cmp_box", name: "duckbot-box", autoPauseMinutes: 30, createdAt: NOW },
  agents: [CODEX, { ...CODEX, agent: "agy" }],
  checkedAt: NOW,
};
const computers =
  (...desktops: object[]) =>
  async () => ({ desktops, computer: BOX, sandboxes: [BOX] });
const SLOTS: ModelSlots = {
  main: { model: { vendor: "openai", model: "gpt-5.5" }, effort: "high" },
  background: { model: { vendor: "openai", model: "gpt-4.5" }, effort: "high" },
  backup: null,
};

function open(
  search: string,
  {
    slots = SLOTS,
    vendors = [OPENAI, ANTHROPIC],
    favorites = [],
    ...methods
  }: Record<string, unknown> & { slots?: ModelSlots; vendors?: VendorEntry[]; favorites?: ModelRef[] } = {},
) {
  let saved = slots;
  let stars = favorites;
  const setModelFavorite = vi.fn(async (star: SetModelFavoriteInput) => (stars = withFavorite(stars, star)));
  const setModelSlots = vi.fn(async (next: ModelSlots) => (saved = next));
  const updateVendor = vi.fn(async () => vendors);
  const href = { current: "" };
  const client = fakeClient({
    setModelSlots,
    setModelFavorite,
    getModelFavorites: async () => stars,
    updateVendor,
    listVendors: async () => vendors,
    getModelSlots: async () => saved,
    listMcpServers: async () => [],
    listApps: async () => ({ configured: true, catalog: [], connections: [] }),
    getComputers: async () => ({ desktops: [], sandboxes: [] }),
    me: async () => ({ user: USER, bots: [BOT], hasModelKey: true }),
    ...(methods as object),
  });
  render(
    <Providers client={client}>
      <MemoryNavigation initial={`/?settings=models${search}`} hrefRef={href}>
        <SettingsHost />
      </MemoryNavigation>
    </Providers>,
  );
  return { setModelSlots, setModelFavorite, updateVendor, href };
}
const card = (name: RegExp) => screen.findByRole("button", { name });
const picker = (name: string) => screen.findByRole("dialog", { name });

describe("Model Slot cards", () => {
  it("show the function, the Model, and the Effort, and open the picker", async () => {
    const { href, setModelSlots } = open("");
    expect((await card(/^Main model/)).textContent).toMatch(/Chat and main work\..*GPT-5\.5.*High/);
    // The saved Effort of a Model without Effort stays, but it has no function.
    expect((await card(/^Background model/)).textContent).toMatch(/Titles and summaries\..*gpt-4\.5.*No effort/);
    expect((await card(/^Backup model/)).textContent).toMatch(/If the main model fails\..*None/);
    fireEvent.click(await card(/^Main model/));
    expect(await picker("Main model")).toBeTruthy();
    expect(href.current).toContain("slot=main");
    expect(setModelSlots).not.toHaveBeenCalled();
  });

  it("show the stop date and the replacement of a saved Model, and keep the choice (#271)", async () => {
    vi.setSystemTime("2026-12-29T12:00:00Z");
    const saved = (model: string) => ({ model: { vendor: "openai" as const, model }, effort: "low" as const });
    const old = ["gpt-5-mini", "gpt-4o"].map((id) => ({ id, enabled: true }));
    const { setModelSlots } = open("&slot=main", {
      vendors: [{ ...OPENAI, models: [...OPENAI.models, ...old] }],
      slots: { main: saved("gpt-5-mini"), background: saved("gpt-4o"), backup: saved("gpt-5.5") },
    });
    const dialog = within(await picker("Main model"));
    expect(dialog.getByText("Stopped on 11 December 2026")).toBeTruthy();
    expect(dialog.getByText("Use GPT-6.1 Terra.")).toBeTruthy();
    expect(dialog.getByRole("radio", { name: /GPT-5 mini.*Stopped/ }).getAttribute("aria-checked")).toBe("true");
    expect(dialog.getByRole("radio", { name: /gpt-4o.*Stops soon/ })).toBeTruthy();
    const text = async (name: RegExp) => (await card(name)).textContent;
    expect(await text(/^Main model/)).toMatch(/Stopped on 11 December 2026\. Use GPT-6\.1 Terra\..*GPT-5 mini/);
    expect(await text(/^Background model/)).toMatch(/Stops on 14 January 2027\. Use GPT-6 Luna\./);
    expect(await text(/^Backup model/)).toMatch(/If the main model fails\./);
    expect(setModelSlots).not.toHaveBeenCalled();
  });

  it("show the Main Model that works in the background behind a Coding Agent", async () => {
    open("", {
      slots: { ...SLOTS, background: null, agent: "claude-code", claude: { model: "sonnet", effort: "low" } },
    });
    expect((await card(/^Main model/)).textContent).toMatch(/Claude Code.*Sonnet · Low/i);
    expect((await card(/^Background model/)).textContent).toMatch(/GPT-5\.5/);
  });
});

describe("Model picker", () => {
  it("offers the Effort levels of the Model, or `No effort`", async () => {
    const { setModelSlots } = open("&slot=main");
    const main = await picker("Main model");
    const effort = within(main).getByRole("radiogroup", { name: "Main model effort" });
    expect(
      within(effort)
        .getAllByRole("radio")
        .map((r) => r.getAttribute("aria-label")),
    ).toEqual(["Low", "Medium", "High", "Extra"]);
    fireEvent.click(within(effort).getByRole("radio", { name: "Extra" }));
    await waitFor(() =>
      expect(setModelSlots).toHaveBeenCalledWith({
        ...SLOTS,
        main: { ...SLOTS.main, effort: "high", exactEffort: "extra" },
      }),
    );
    expect((await card(/^Main model/)).textContent).toMatch(/GPT-5\.5.*Extra/);
    cleanup();
    open("&slot=background");
    const background = await picker("Background model");
    expect(within(background).getByText("No effort")).toBeTruthy();
    expect(within(background).queryByRole("radio", { name: /^Max/ })).toBeNull();
  });

  it("keeps a saved `Max` visible, and says that it gives the same result as `High`", async () => {
    open("&slot=main", { slots: { ...SLOTS, main: { ...SLOTS.main!, effort: "max" } } });
    const effort = within(within(await picker("Main model")).getByRole("radiogroup", { name: "Main model effort" }));
    expect(effort.getByRole("radio", { name: "Max, same as High" }).getAttribute("aria-checked")).toBe("true");
    expect(effort.getByText("Same as High")).toBeTruthy();
    // After a different choice, the weaker `Max` is not offered again.
    fireEvent.click(effort.getByRole("radio", { name: "Extra" }));
    await waitFor(() => expect(effort.queryByRole("radio", { name: /^Max/ })).toBeNull());
  });

  it("offers Fast only for a Model that has it, and the card shows it", async () => {
    const { setModelSlots } = open("&slot=main", {
      vendors: [{ ...OPENAI, models: [...OPENAI.models, { id: "gpt-5-mini", enabled: true }] }, ANTHROPIC],
    });
    const dialog = within(await picker("Main model"));
    const speed = () => dialog.getByRole("radiogroup", { name: "Main model speed" });
    expect(within(speed()).getByRole("radio", { name: "Standard" }).getAttribute("aria-checked")).toBe("true");
    expect(dialog.getByText("Fast can cost more.")).toBeTruthy();
    expect((await card(/^Main model/)).textContent).not.toContain("Fast");
    fireEvent.click(within(speed()).getByRole("radio", { name: "Fast" }));
    await waitFor(() =>
      expect(setModelSlots).toHaveBeenLastCalledWith({ ...SLOTS, main: { ...SLOTS.main, speed: "fast" } }),
    );
    await waitFor(async () => expect((await card(/^Main model/)).textContent).toMatch(/High.*Fast/));
    const main = await card(/^Main model/);
    expect(main.querySelector(".lucide-zap")).toBeTruthy();

    // A Model with Fast keeps the choice, and a Model without it removes the choice.
    fireEvent.click(dialog.getByRole("radio", { name: /gpt-4\.5/ }));
    await waitFor(() => expect(setModelSlots.mock.lastCall![0].main?.speed).toBe("fast"));
    fireEvent.click(dialog.getByRole("radio", { name: /GPT-5 mini/ }));
    await waitFor(() => expect(dialog.queryByRole("radiogroup", { name: "Main model speed" })).toBeNull());
    expect(setModelSlots.mock.lastCall![0].main).not.toHaveProperty("speed");
    expect((await card(/^Main model/)).textContent).not.toContain("Fast");
  });

  it("shows the options of a Coding Agent, and changes only what the User selects", async () => {
    const codex = { model: "gpt-6-sol", effort: "high", exactEffort: "extra" } as const;
    const { setModelSlots } = open("&slot=main", {
      slots: { ...SLOTS, agent: "codex", codex },
      getComputers: computers(MAC),
    });
    const dialog = within(await picker("Main model"));
    expect((await card(/^Main model/)).textContent).toMatch(/Codex.*Gpt-6-sol · Extra/);
    const speed = within(dialog.getByRole("radiogroup", { name: "Codex speed" }));
    fireEvent.click(speed.getByRole("radio", { name: "Fast" }));
    await waitFor(() =>
      expect(setModelSlots).toHaveBeenLastCalledWith({ ...SLOTS, agent: "codex", codex: { ...codex, speed: "fast" } }),
    );
    await waitFor(async () => expect((await card(/^Main model/)).textContent).toMatch(/Extra.*Fast/));
    // The default Model of the CLI: Duck Bot does not know if it has Fast.
    const id = dialog.getByRole("textbox", { name: "Codex model ID" });
    fireEvent.change(id, { target: { value: "" } });
    fireEvent.blur(id);
    await waitFor(() => expect(dialog.queryByRole("radiogroup", { name: "Codex speed" })).toBeNull());
    expect((await card(/^Main model/)).textContent).not.toContain("Fast");
  });

  it("shows the Effort levels of a new Model that only the server knows", async () => {
    const nova = { ...OPENAI, models: [...OPENAI.models, { id: "nova-1", enabled: true }] };
    const getModelCatalog = async () => ({ "openai/nova-1": { effort: { low: "low", max: "max" } } });
    const { setModelSlots } = open("&slot=main", { vendors: [nova, ANTHROPIC], getModelCatalog });
    const dialog = await picker("Main model");
    // The catalog of the server is here: it has no `gpt-5.5`.
    expect(await within(dialog).findByText("No effort")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("radio", { name: /nova-1/ }));
    const model = { vendor: "openai", model: "nova-1" };
    await waitFor(() => expect(setModelSlots).toHaveBeenCalledWith({ ...SLOTS, main: { model, effort: "max" } }));
    const effort = await within(dialog).findByRole("radiogroup", { name: "Main model effort" });
    expect(
      within(effort)
        .getAllByRole("radio")
        .map((r) => r.getAttribute("aria-label")),
    ).toEqual(["Low", "Max"]);
    expect((await card(/^Main model/)).textContent).toMatch(/nova-1.*Max/);
  });

  it("changes a level that the new Model does not support to the nearest one", async () => {
    const pro = { ...OPENAI, models: [...OPENAI.models, { id: "gpt-5.5-pro", enabled: true }] };
    const { setModelSlots } = open("&slot=main", {
      vendors: [pro, ANTHROPIC],
      slots: { ...SLOTS, main: { ...SLOTS.main!, effort: "low" } },
    });
    const dialog = await picker("Main model");
    fireEvent.click(within(dialog).getByRole("radio", { name: /gpt-5\.5-pro/ }));
    await waitFor(() =>
      expect(setModelSlots).toHaveBeenCalledWith({
        ...SLOTS,
        main: { model: { vendor: "openai", model: "gpt-5.5-pro" }, effort: "medium" },
      }),
    );
    const medium = await within(dialog).findByRole("radio", { name: "Medium" });
    await waitFor(() => expect(medium.getAttribute("aria-checked")).toBe("true"));
    expect(within(dialog).queryByRole("radio", { name: "Low" })).toBeNull();
  });

  it("shows the level in use when the saved one is not supported", async () => {
    const main = { model: { vendor: "openai" as const, model: "gpt-5-pro" }, effort: "low" as const };
    const { setModelSlots } = open("&slot=main", { slots: { ...SLOTS, main } });
    const effort = within(await picker("Main model")).getByRole("radiogroup", { name: "Main model effort" });
    const [high, ...others] = within(effort).getAllByRole("radio");
    expect(high!.getAttribute("aria-label")).toBe("High");
    expect(high!.getAttribute("aria-checked")).toBe("true");
    expect(others).toEqual([]);
    expect(document.body.textContent).toMatch(/Main model.*gpt-5-pro.*High/);
    expect(setModelSlots).not.toHaveBeenCalled();
    // The next Model starts from the level that the User sees.
    fireEvent.click(within(await picker("Main model")).getByRole("radio", { name: /GPT-5\.5/ }));
    await waitFor(() =>
      expect(setModelSlots).toHaveBeenCalledWith({
        ...SLOTS,
        main: { model: { vendor: "openai", model: "gpt-5.5" }, effort: "high" },
      }),
    );
  });

  it("does not repeat `Same as` for a Model with its own `Max`", async () => {
    const main = { model: { vendor: "anthropic" as const, model: "claude-opus-5-5" }, effort: "max" as const };
    open("&slot=main", { slots: { ...SLOTS, main } });
    const dialog = within(await picker("Main model"));
    expect(dialog.getByRole("radio", { name: "Max" }).getAttribute("aria-checked")).toBe("true");
    expect(dialog.queryByText(/Same as/)).toBeNull();
  });

  it("selects a Model of a different provider and stays open", async () => {
    const { setModelSlots } = open("&slot=backup");
    const dialog = await picker("Backup model");
    fireEvent.click(within(dialog).getByRole("radio", { name: "Anthropic" }));
    fireEvent.click(within(dialog).getByRole("radio", { name: /Opus 5\.5/ }));
    await waitFor(() =>
      expect(setModelSlots).toHaveBeenCalledWith({
        ...SLOTS,
        backup: { model: { vendor: "anthropic", model: "claude-opus-5-5" }, effort: "medium" },
      }),
    );
    expect(await within(dialog).findByRole("radiogroup", { name: "Backup model effort" })).toBeTruthy();
  });

  it("saves two fast choices, also when the first answer is slow", async () => {
    const bodies: ModelSlots[] = [];
    let answer = () => {};
    open("&slot=main", {
      setModelSlots: async (next: ModelSlots) => {
        bodies.push(next);
        if (bodies.length === 1) await new Promise<void>((resolve) => (answer = resolve));
        return next;
      },
    });
    const dialog = await picker("Main model");
    fireEvent.click(within(dialog).getByRole("radio", { name: "Anthropic" }));
    fireEvent.click(within(dialog).getByRole("radio", { name: /Opus 5\.5/ }));
    fireEvent.click(within(dialog).getByRole("radio", { name: "Low" }));
    await waitFor(() => expect(bodies).toHaveLength(1));
    answer();
    await waitFor(() => expect(bodies).toHaveLength(2));
    expect(bodies[1]!.main).toEqual({ model: { vendor: "anthropic", model: "claude-opus-5-5" }, effort: "low" });
  });

  it("changes nothing for a search, a cleared search, or a second press on the Model in use", async () => {
    const { setModelSlots } = open("&slot=main");
    const dialog = await picker("Main model");
    const search = within(dialog).getByRole("searchbox", { name: "Search models" });
    fireEvent.change(search, { target: { value: "opus" } });
    expect(within(dialog).queryByRole("radio", { name: /GPT-5\.5/ })).toBeNull();
    fireEvent.change(search, { target: { value: "nothing" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Clear search" }));
    const current = within(dialog).getByRole("radio", { name: /GPT-5\.5/ });
    expect(current.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(current);
    expect(setModelSlots).not.toHaveBeenCalled();
  });

  it("offers each Coding Agent on each computer for the Main Model only, and saves both", async () => {
    const { setModelSlots } = open("&slot=main", {
      getComputers: computers(MAC, desktop("dsk_mini", "Mac mini", { presence: "offline" })),
    });
    const dialog = within(await picker("Main model"));
    const agent = (name: string) => dialog.findByRole("radio", { name });
    const use = () =>
      fireEvent.click(within(dialog.getByRole("radiogroup", { name: "Main model" })).getByRole("radio"));
    await agent("Codex on MacBook Pro");
    // Antigravity needs a Desktop.
    expect(dialog.queryByRole("radio", { name: /Antigravity/ })).toBeNull();
    fireEvent.click(await agent("Codex on duckbot-box"));
    expect(setModelSlots).not.toHaveBeenCalled();
    expect(dialog.getByText("Used in chat only. Routines and background work use a provider model.")).toBeTruthy();
    use();
    const saved = { ...SLOTS, agent: "codex", agentComputer: "cmp_box" };
    await waitFor(() => expect(setModelSlots).toHaveBeenLastCalledWith(saved));
    expect(await dialog.findByLabelText("Codex model ID")).toBeTruthy();
    await waitFor(async () => expect((await card(/^Main model/)).textContent).toMatch(/Codex.*duckbot-box/));
    // The same Coding Agent on a different computer is not the choice in use.
    fireEvent.click(await agent("Codex on Mac mini, Offline"));
    expect(dialog.queryByLabelText("Codex model ID")).toBeNull();
    use();
    await waitFor(() => expect(setModelSlots).toHaveBeenLastCalledWith({ ...saved, agentComputer: "dsk_mini" }));
    await waitFor(async () => expect((await card(/^Main model/)).textContent).toMatch(/Mac mini.*Offline/));
    // A provider Model removes both.
    fireEvent.click(dialog.getByRole("radio", { name: "Anthropic" }));
    fireEvent.click(dialog.getByRole("radio", { name: /Opus 5\.5/ }));
    await waitFor(() => expect(setModelSlots.mock.lastCall![0].main?.model.vendor).toBe("anthropic"));
    expect(setModelSlots.mock.lastCall![0].agent).toBeUndefined();
    expect(setModelSlots.mock.lastCall![0].agentComputer).toBeUndefined();
    cleanup();
    open("&slot=backup", { getComputers: computers(MAC) });
    expect(within(await picker("Backup model")).queryByRole("radio", { name: /Codex/ })).toBeNull();
  });

  it.each([false, true])("says that the computer of the slot was removed (phone: %s)", async (phone) => {
    width.phone = phone;
    const { setModelSlots } = open("&slot=main", {
      slots: { ...SLOTS, agent: "codex", agentComputer: "dsk_gone" },
      getComputers: computers(MAC),
    });
    const dialog = within(await picker("Main model"));
    expect(await dialog.findByText("The computer of Codex was removed.")).toBeTruthy();
    // The drawer of a phone hides the page behind it.
    if (!phone) expect((await card(/^Main model/)).textContent).toMatch(/The computer of Codex was removed\./);
    // Only the User selects another computer.
    expect(setModelSlots).not.toHaveBeenCalled();
    expect(dialog.getAllByRole("radio", { name: /Codex/ }).map((r) => r.getAttribute("aria-label"))).toEqual([
      "Codex on MacBook Pro",
      "Codex on duckbot-box",
    ]);
  });

  it("has no row for a Coding Agent without a computer", async () => {
    open("&slot=main", {
      slots: { ...SLOTS, agent: "codex" },
      getComputers: async () => ({ desktops: [], computer: { ...BOX, computer: null, agents: [] } }),
    });
    const dialog = within(await picker("Main model"));
    expect(await dialog.findByText("No computer has Codex.")).toBeTruthy();
    expect(dialog.queryByRole("radio", { name: /Codex/ })).toBeNull();
  });

  it("keeps a slot from before the computers as it is, until the User selects one", async () => {
    const { setModelSlots } = open("&slot=main", {
      slots: { ...SLOTS, agent: "codex" },
      getComputers: computers(MAC),
    });
    const dialog = within(await picker("Main model"));
    await dialog.findByRole("radio", { name: "Codex on MacBook Pro" });
    expect(dialog.getByRole("radiogroup", { name: "Providers" }).querySelector('[aria-checked="true"]')).toBe(
      within(dialog.getByRole("radiogroup", { name: "Providers" })).getByRole("radio", { name: "Codex" }),
    );
    expect(dialog.getByText(/Each Bot uses the computer in its Computers page\./)).toBeTruthy();
    expect(setModelSlots).not.toHaveBeenCalled();
  });
});

describe("Favorite Models", () => {
  const GPT_41 = { vendor: "openai" as const, model: "gpt-4.5" };
  const OPUS = { vendor: "anthropic" as const, model: "claude-opus-5-5" };
  const names = (dialog: HTMLElement, group = "Main model") =>
    within(within(dialog).getByRole("radiogroup", { name: group }))
      .getAllByRole("radio")
      .map((r) => r.textContent);
  const source = (dialog: HTMLElement, name: string) => fireEvent.click(within(dialog).getByRole("radio", { name }));

  it("come first in the list of a provider and in the search, and have their own list", async () => {
    const { setModelSlots } = open("&slot=main", { favorites: [OPUS, GPT_41] });
    const dialog = await picker("Main model");
    await within(dialog).findByRole("button", { name: "Remove OpenAI gpt-4.5 from favorites" });
    expect(names(dialog)).toEqual(["gpt-4.5", "GPT-5.5"]);
    const search = within(dialog).getByRole("searchbox", { name: "Search models" });
    fireEvent.change(search, { target: { value: "gpt" } });
    expect(names(dialog)).toEqual(["gpt-4.5", "GPT-5.5"]);
    fireEvent.change(search, { target: { value: "" } });
    source(dialog, "Favorites");
    expect(names(dialog)).toEqual(["gpt-4.5", "Opus 5.5"]);
    expect(setModelSlots).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("radio", { name: /Opus 5\.5/ }));
    await waitFor(() => expect(setModelSlots.mock.lastCall![0].main!.model).toEqual(OPUS));
  });

  it("change with the star, which selects no Model and moves no row under the pointer", async () => {
    const { setModelFavorite, setModelSlots } = open("&slot=main");
    const dialog = await picker("Main model");
    source(dialog, "Favorites");
    expect(await within(dialog).findByText("No favorites yet")).toBeTruthy();
    source(dialog, "OpenAI");
    fireEvent.click(within(dialog).getByRole("button", { name: "Add OpenAI gpt-4.5 to favorites" }));
    const remove = { name: "Remove OpenAI gpt-4.5 from favorites" };
    await within(dialog).findByRole("button", remove);
    expect(names(dialog)).toEqual(["GPT-5.5", "gpt-4.5"]);
    source(dialog, "Favorites");
    expect(names(dialog)).toEqual(["gpt-4.5"]);
    fireEvent.click(within(dialog).getByRole("button", remove));
    // The row stays, so the User can put the star back.
    await within(dialog).findByRole("button", { name: "Add OpenAI gpt-4.5 to favorites" });
    source(dialog, "OpenAI");
    source(dialog, "Favorites");
    expect(within(dialog).getByText("No favorites yet")).toBeTruthy();
    await waitFor(() =>
      expect(setModelFavorite.mock.calls).toEqual([
        [{ model: GPT_41, favorite: true }],
        [{ model: GPT_41, favorite: false }],
      ]),
    );
    expect(setModelSlots).not.toHaveBeenCalled();
  });

  it("goes back to the saved star after a failure", async () => {
    let fail = () => {};
    open("&slot=main", {
      setModelFavorite: () => new Promise((_, reject) => (fail = () => reject(new Error("Offline")))),
    });
    const dialog = await picker("Main model");
    const add = { name: "Add OpenAI GPT-5.5 to favorites" };
    fireEvent.click(await within(dialog).findByRole("button", add));
    await within(dialog).findByRole("button", { name: "Remove OpenAI GPT-5.5 from favorites" });
    fail();
    expect(await within(dialog).findByRole("button", add)).toBeTruthy();
  });

  it("shows an error and no star when the favorites do not load, and the picker works", async () => {
    const { setModelSlots } = open("&slot=main", { getModelFavorites: () => Promise.reject(new Error("Offline")) });
    const dialog = await picker("Main model");
    source(dialog, "Favorites");
    expect(await within(dialog).findByRole("button", { name: "Try again" })).toBeTruthy();
    expect(within(dialog).queryByText("No favorites yet")).toBeNull();
    source(dialog, "OpenAI");
    expect(within(dialog).queryByRole("button", { name: /favorites$/ })).toBeNull();
    fireEvent.click(within(dialog).getByRole("radio", { name: /gpt-4\.5/ }));
    await waitFor(() => expect(setModelSlots).toHaveBeenCalled());
  });

  it("of a provider without a key are visible, but the User cannot select them", async () => {
    const { setModelSlots } = open("&slot=main", {
      vendors: [OPENAI, { ...ANTHROPIC, hasKey: false }],
      favorites: [OPUS],
    });
    const dialog = await picker("Main model");
    const opus = () => within(dialog).getByRole<HTMLButtonElement>("radio", { name: /Opus 5\.5/ });
    source(dialog, "Favorites");
    await waitFor(() => expect(opus().textContent).toBe("Opus 5.5Key missing"));
    fireEvent.change(within(dialog).getByRole("searchbox"), { target: { value: "opus 5.5 anthropic" } });
    expect(opus().textContent).toBe("Opus 5.5Key missing");
    fireEvent.change(within(dialog).getByRole("searchbox"), { target: { value: "" } });
    source(dialog, "Anthropic");
    expect(within(dialog).getByText("Anthropic · Key missing")).toBeTruthy();
    expect(opus().disabled).toBe(true);
    fireEvent.click(opus());
    expect(setModelSlots).not.toHaveBeenCalled();
  });
});

describe("Models of one provider", () => {
  const MIXED = {
    ...OPENAI,
    models: [
      ...OPENAI.models,
      { id: "gpt-image-2", enabled: true },
      { id: "gpt-image-1", enabled: false },
      { id: "whisper-1", enabled: false },
      { id: "nova-voice", enabled: false, type: "speech" as const },
      { id: "gpt-realtime", enabled: true },
      { id: "nova-live", enabled: true, type: "realtime" as const },
    ],
  };
  const vendors = [MIXED, ANTHROPIC];
  const groups = () =>
    screen
      .getAllByRole("button")
      .filter((b) => b.getAttribute("data-slot") === "collapsible-trigger")
      .map((b) => `${b.textContent} ${b.getAttribute("aria-expanded") === "true" ? "open" : "closed"}`);
  const tabs = () => screen.getAllByRole("tab").map((t) => t.textContent);
  const search = (value: string) =>
    fireEvent.change(screen.getByRole("searchbox", { name: "Search models" }), { target: { value } });

  it("keeps Refresh in the header and Key above the model filters on a phone", async () => {
    width.phone = true;
    open("&provider=openai", { vendors });
    const filter = await screen.findByRole("tab", { name: "All 8" });
    const key = screen.getByText("Key");
    const refresh = screen.getByRole("button", { name: "Refresh models" });
    expect(refresh.compareDocumentPosition(key) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(key.compareDocumentPosition(filter) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "OpenAI key options" })).toHaveLength(1);
  });

  it("are in groups by type, with `Chat` open and with supported `Realtime`", async () => {
    open("&provider=openai", { vendors });
    await screen.findByRole("tab", { name: "All 8" });
    expect(tabs()).toEqual(["All 8", "On 4", "Off 4"]);
    expect(groups()).toEqual([
      "Chat2 of 3 on open",
      "Image1 of 2 on closed",
      "Speech0 of 1 on closed",
      "Transcription0 of 1 on closed",
      "Realtime1 of 1 on closed",
    ]);
    fireEvent.click(screen.getByRole("button", { name: /^Image/ }));
    expect(screen.getByRole("switch", { name: "gpt-image-2" })).toBeTruthy();
    expect(screen.queryByText(/realtime|nova-live/)).toBeNull();
  });

  it("shows `In use` without a switch for each Model Slot", async () => {
    open("&provider=openai", { vendors });
    const chat = within(await screen.findByRole("list", { name: "Chat" }));
    expect(chat.getAllByText("In use")).toHaveLength(2);
    expect(chat.getByText(/^Main model/)).toBeTruthy();
    expect(chat.getByText(/^Background model/)).toBeTruthy();
    expect(chat.getAllByRole("switch").map((s) => s.getAttribute("aria-label"))).toEqual(["gpt-5.4-pro"]);
  });

  it("the search opens each group with results, and the tabs count the results", async () => {
    const { href } = open("&provider=openai", { vendors });
    await screen.findByRole("tab", { name: "All 8" });
    search("gpt");
    await waitFor(() => expect(tabs()).toEqual(["All 6", "On 4", "Off 2"]));
    expect(groups()).toEqual(["Chat3 models open", "Image2 models open", "Realtime1 model open"]);
    expect(href.current).toContain("q=gpt");
    search("no such model");
    expect(await screen.findByText("No models match “no such model”.")).toBeTruthy();
    expect(tabs()).toEqual(["All 0", "On 0", "Off 0"]);
    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    await waitFor(() => expect(tabs()).toEqual(["All 8", "On 4", "Off 4"]));
  });

  it("the tab `Off` is in the address and shows only the Models that are off", async () => {
    const { href, updateVendor } = open("&provider=openai", { vendors });
    fireEvent.click(await screen.findByRole("tab", { name: "Off 4" }));
    await waitFor(() => expect(href.current).toBe("/?settings=models&provider=openai&show=off"));
    expect(groups()).toEqual(["Chat1 off open", "Image1 off open", "Speech1 off open", "Transcription1 off open"]);
    fireEvent.click(screen.getByRole("switch", { name: "whisper-1" }));
    // The hidden Models stay in the saved list.
    await waitFor(() =>
      expect(updateVendor).toHaveBeenCalledWith("openai", {
        models: MIXED.models.map((m) => (m.id === "whisper-1" ? { ...m, enabled: true } : m)),
      }),
    );
  });

  it("a typed Model that is not for chat starts off, and an unsupported Realtime Model is not offered", async () => {
    const { updateVendor } = open("&provider=openai", { vendors });
    await screen.findByRole("tab", { name: "All 8" });
    search("gpt-realtime-unknown");
    expect(await screen.findByText("No models match “gpt-realtime-unknown”.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add" })).toBeNull();
    search("tts-1");
    fireEvent.click(await screen.findByRole("button", { name: "Add" }));
    await waitFor(() =>
      expect(updateVendor).toHaveBeenCalledWith("openai", {
        models: [...MIXED.models, { id: "tts-1", enabled: false }],
      }),
    );
  });

  it.each(["Main", "Background", "Backup"])("the %s picker shows chat Models only", async (name) => {
    open(`&slot=${name.toLowerCase()}`, { vendors });
    const dialog = await picker(`${name} model`);
    fireEvent.click(within(dialog).getByRole("radio", { name: "OpenAI" }));
    const names = () =>
      within(dialog)
        .getAllByRole("radio")
        .map((r) => r.textContent);
    expect(names().join()).toContain("GPT-5.5");
    expect(names().join()).not.toMatch(/image|whisper|nova|realtime/);
    fireEvent.change(within(dialog).getByRole("searchbox"), { target: { value: "gpt-image" } });
    expect(within(dialog).getByText("No models match")).toBeTruthy();
  });

  it("the page of a phone has the search below it", async () => {
    width.phone = true;
    open("&provider=openai", { vendors });
    await screen.findByRole("tab", { name: "All 8" });
    const field = screen.getByRole("searchbox", { name: "Search models" });
    expect(field.closest('[data-slot="action-bar"]')).toBeTruthy();
    search("whisper");
    await waitFor(() => expect(groups()).toEqual(["Transcription1 model open"]));
  });
});

describe("Provider problems", () => {
  const broken = { ...OPENAI, problem: { code: "limit_reached" as const, at: NOW } };

  it("show beside the provider with one `Fix`, which opens the repair", async () => {
    const { href } = open("", { vendors: [broken, ANTHROPIC] });
    expect(await screen.findByText("Key limit reached")).toBeTruthy();
    expect(screen.getByText("1 model on")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: /^Fix/ })).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Fix OpenAI" }));
    await waitFor(() => expect(href.current).toBe("/?settings=models&provider=openai"));
    fireEvent.click(await screen.findByRole("button", { name: "Replace key" }));
    expect(await screen.findByLabelText("OpenAI key")).toBeTruthy();
  });

  it("asks the provider again when it did not answer", async () => {
    const { updateVendor } = open("&provider=openai", {
      vendors: [{ ...OPENAI, problem: { code: "unavailable", at: NOW } }],
    });
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    await waitFor(() => expect(updateVendor).toHaveBeenCalledWith("openai", { refresh: true }));
  });

  it("offers `Back to Models` for an unknown provider", async () => {
    const { href } = open("&provider=nobody");
    expect(await screen.findByText("Unknown provider")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Back to Models" }));
    await waitFor(() => expect(href.current).toBe("/?settings=models"));
  });
});

it("offers `Add provider` when there is no provider", async () => {
  const { href } = open("", { vendors: [], slots: { main: null, background: null, backup: null } });
  expect(await screen.findByText("No provider yet")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Add provider" }));
  await waitFor(() => expect(href.current).toContain("add=provider"));
});

describe("Phone", () => {
  it("has the search and `+` below the page, and the search changes no Model Slot", async () => {
    width.phone = true;
    const { href, setModelSlots } = open("");
    await card(/^Main model/);
    expect(screen.getAllByRole("button", { name: "Add provider" })).toHaveLength(1);
    const search = screen.getByRole("searchbox", { name: "Search models" });
    expect(search.closest('[data-slot="action-bar"]')).toBeTruthy();
    fireEvent.change(search, { target: { value: "opus" } });
    expect(await screen.findByText("Anthropic · On")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Main model/ })).toBeNull();
    fireEvent.change(search, { target: { value: "zzz" } });
    fireEvent.click(await screen.findByRole("button", { name: "Clear search" }));
    expect((await card(/^Main model/)).textContent).toContain("GPT-5.5");
    expect(href.current).toBe("/?settings=models");
    expect(setModelSlots).not.toHaveBeenCalled();
  });

  it("opens the picker as a drawer", async () => {
    width.phone = true;
    open("");
    fireEvent.click(await card(/^Main model/));
    const drawer = await picker("Main model");
    expect(drawer.getAttribute("data-slot")).toBe("drawer-content");
    expect(within(drawer).getByRole("radiogroup", { name: "Main model effort" })).toBeTruthy();
    expect(within(drawer).getByRole("radiogroup", { name: "Main model speed" })).toBeTruthy();
  });

  it("explains a level with the same result below the levels", async () => {
    width.phone = true;
    open("&slot=main", { slots: { ...SLOTS, main: { ...SLOTS.main!, effort: "max" } } });
    expect(within(await picker("Main model")).getByText("Max: same as High")).toBeTruthy();
  });
});

describe("Advanced (#209)", () => {
  const JEV = { vendor: "openrouter", model: "typesafe/jev-1.16" } as const;
  const OPENROUTER = vendor({
    vendor: "openrouter",
    label: "OpenRouter",
    models: [
      { id: "example/chat", enabled: true, type: "chat" },
      { id: JEV.model, enabled: true, type: "decision" },
      { id: "typesafe/jev-1.13", enabled: false, type: "decision" },
    ],
  });
  const vendors = [OPENAI, OPENROUTER];
  const advanced = () => card(/^Advanced/);
  const savedDecision = (model: string): ModelSlots => ({
    ...SLOTS,
    advanced: { decision: { model: { vendor: "openrouter", model } } },
  });

  it("is closed, and has only the Models that Duck Bot uses", async () => {
    const { href } = open("", { vendors });
    expect((await advanced()).getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("Decision model")).toBeNull();
    fireEvent.click(await advanced());
    expect(href.current).toContain("show=advanced");
    expect((await card(/^Transcription model/)).textContent).toMatch(/Turns voice into text\..*None/);
    expect((await card(/^Speech model/)).textContent).toMatch(/Reads answers aloud\..*None/);
    expect((await card(/^Image model/)).textContent).toMatch(/Makes and edits pictures\..*None/);
  });

  // The comparison of #212 did not pass yet.
  it("does not offer the Decision Model, also with a link to its picker", async () => {
    open("&slot=decision", { vendors });
    expect(await card(/^Image model/)).toBeTruthy();
    expect(screen.queryByText("Decision model")).toBeNull();
    expect((await advanced()).textContent).toContain("Image and voice models.");
  });

  it("keeps a saved Decision Model: the User can change and remove it", async () => {
    const { setModelSlots, href } = open("&show=advanced", { vendors, slots: savedDecision("typesafe/jev-1.13") });
    expect((await card(/^Decision model/)).textContent).toMatch(/Picks who replies in a Group\..*Jev 1\.13/);
    fireEvent.click(await card(/^Decision model/));
    const dialog = within(await picker("Decision model"));
    expect(dialog.queryByRole("radio", { name: "OpenAI" })).toBeNull();
    expect(dialog.queryByRole("radio", { name: /chat/ })).toBeNull();
    expect(dialog.getByText("The Background model decides.")).toBeTruthy();
    fireEvent.click(dialog.getByRole("radio", { name: /Jev 1\.16/ }));
    await waitFor(() =>
      expect(setModelSlots).toHaveBeenLastCalledWith({ ...SLOTS, advanced: { decision: { model: JEV } } }),
    );
    fireEvent.click(await dialog.findByRole("radio", { name: "None" }));
    await waitFor(() => expect(setModelSlots).toHaveBeenLastCalledWith({ ...SLOTS, advanced: { decision: null } }));
    await waitFor(() => expect(screen.queryByText("Decision model")).toBeNull());
    expect(href.current).toContain("show=advanced");
    expect((await advanced()).getAttribute("aria-expanded")).toBe("true");
  });

  it("selects a Realtime Model and voice for Live Calls", async () => {
    const model = { vendor: "openai", model: "gpt-realtime-2.1" };
    const { setModelSlots } = open("&show=advanced", {
      vendors: [{ ...OPENAI, models: [...OPENAI.models, { id: model.model, enabled: true }] }],
    });
    fireEvent.click(await card(/^Realtime model/));
    const dialog = within(await picker("Realtime model"));
    fireEvent.click(dialog.getByRole("radio", { name: /realtime/i }));
    fireEvent.click(await dialog.findByRole("radio", { name: /Marin/ }));
    await waitFor(() =>
      expect(setModelSlots).toHaveBeenLastCalledWith({ ...SLOTS, advanced: { realtime: { model, voice: "marin" } } }),
    );
  });

  it("selects a Transcription Model of OpenAI, and tells who gets the voice (#213)", async () => {
    const openai = {
      ...OPENAI,
      models: [...OPENAI.models, { id: "whisper-1", enabled: true, type: "transcription" as const }],
    };
    const { setModelSlots } = open("&show=advanced", { vendors: [openai, OPENROUTER] });
    fireEvent.click(await card(/^Transcription model/));
    const dialog = within(await picker("Transcription model"));
    expect(dialog.getByText(/^Goes to the provider of this model\./)).toBeTruthy();
    expect(dialog.getByText("The microphone button is hidden.")).toBeTruthy();
    fireEvent.click(dialog.getByRole("radio", { name: /whisper/i }));
    const transcription = { model: { vendor: "openai", model: "whisper-1" } };
    await waitFor(() => expect(setModelSlots).toHaveBeenLastCalledWith({ ...SLOTS, advanced: { transcription } }));
  });

  const ELEVEN = vendor({
    vendor: "elevenlabs",
    label: "ElevenLabs",
    models: [{ id: "eleven_v4", enabled: true, type: "speech" }],
  });
  const SPEAKS = {
    ...OPENAI,
    models: [...OPENAI.models, ...["gpt-4o-mini-tts", "tts-1"].map((id) => ({ id, enabled: true }))],
  };

  it("offers only the quality and the shapes of the selected Image Model (#220)", async () => {
    const model = { vendor: "openai" as const, model: "gpt-image-2" };
    const next = { vendor: "openai" as const, model: "gpt-image-2.6-sunburst" };
    const vendors = [vendor({ ...OPENAI, models: [model, next].map((m) => ({ id: m.model, enabled: true })) })];
    const { setModelSlots } = open("&show=advanced&slot=image", { vendors });
    const dialog = within(await picker("Image model"));
    expect(dialog.queryByRole("radiogroup", { name: "Quality" })).toBeNull();
    fireEvent.click(dialog.getByRole("radio", { name: /image[ -]2(?:Stop.*)?$/i }));
    const names = (group: string) =>
      within(dialog.getByRole("radiogroup", { name: group }))
        .getAllByRole("radio")
        .map((r) => r.textContent);
    await dialog.findByRole("radiogroup", { name: "Quality" });
    expect(names("Quality")).toEqual(["Auto", "Low", "Medium", "High"]);
    expect(names("Shape")).toEqual(["Auto", "1:1", "3:2", "2:3"]);
    fireEvent.click(dialog.getByRole("radio", { name: "High" }));
    await waitFor(() =>
      expect(setModelSlots).toHaveBeenLastCalledWith({ ...SLOTS, advanced: { image: { model, quality: "high" } } }),
    );
    fireEvent.click(await dialog.findByRole("radio", { name: "3:2" }));
    const saved = { quality: "high", shape: "3:2" };
    await waitFor(() =>
      expect(setModelSlots).toHaveBeenLastCalledWith({ ...SLOTS, advanced: { image: { model, ...saved } } }),
    );
    // Another Model of this vendor keeps the choices, and has more levels.
    fireEvent.click(dialog.getByRole("radio", { name: /Sunburst/i }));
    await waitFor(() =>
      expect(setModelSlots).toHaveBeenLastCalledWith({ ...SLOTS, advanced: { image: { model: next, ...saved } } }),
    );
    expect(names("Quality")).toEqual(["AutoDefault", "Low", "Medium", "High", "Extra high", "Max"]);
    fireEvent.click(dialog.getByRole("radio", { name: /^Auto.*Default/ }));
    await waitFor(() =>
      expect(setModelSlots.mock.lastCall![0].advanced!.image).toEqual({
        model: next,
        quality: undefined,
        shape: "3:2",
      }),
    );
  });

  it("loads the options that OpenRouter lists for an Image Model (#220)", async () => {
    const model = { vendor: "openrouter" as const, model: "sample/painter" };
    const listPictureOptions = vi.fn(async () => ({ quality: [], shape: ["1:1", "16:9", "9:16", "4:3"] }));
    open("&show=advanced&slot=image", {
      slots: { ...SLOTS, advanced: { image: { model, shape: "16:9" } } },
      vendors: [vendor({ vendor: "openrouter", label: "OpenRouter", models: [{ id: model.model, enabled: true }] })],
      listPictureOptions,
    });
    const dialog = within(await picker("Image model"));
    const shape = within(await dialog.findByRole("radiogroup", { name: "Shape" }));
    expect(shape.getAllByRole("radio").map((r) => r.textContent)).toEqual(["Auto", "1:1", "16:9", "9:16", "4:3"]);
    expect(shape.getByRole("radio", { name: "16:9" }).getAttribute("aria-checked")).toBe("true");
    expect(dialog.queryByRole("radiogroup", { name: "Quality" })).toBeNull();
    expect(listPictureOptions).toHaveBeenCalledWith(model);
  });

  const speaks = (model: string, voice?: string) => ({
    ...SLOTS,
    advanced: { speech: { model: { vendor: "openai" as const, model }, voice } },
  });
  const names = (dialog: ReturnType<typeof within>, group: string) =>
    within(dialog.getByRole("radiogroup", { name: group }))
      .getAllByRole("radio")
      .map((r) => r.getAttribute("aria-label") ?? r.textContent);

  it.each([
    ["image", "Image model", "openai/gpt-image-2", /gpt image/i, "vercel-ai-gateway", "Vercel AI Gateway"],
    [
      "image",
      "Image model",
      "google/gemini-3.1-flash-image-preview",
      /gemini/i,
      "vercel-ai-gateway",
      "Vercel AI Gateway",
    ],
    ["speech", "Speech model", "deepgram/aura-2", /aura/i, "vercel-ai-gateway", "Vercel AI Gateway"],
    [
      "transcription",
      "Transcription model",
      "openai/gpt-transcribe",
      /transcribe/i,
      "vercel-ai-gateway",
      "Vercel AI Gateway",
    ],
    ["image", "Image model", "@cf/black-forest-labs/flux-1-schnell", /flux/i, "workers-ai", "Workers AI"],
    ["speech", "Speech model", "@cf/deepgram/aura-2-en", /aura/i, "workers-ai", "Workers AI"],
    [
      "transcription",
      "Transcription model",
      "@cf/openai/whisper-large-v3-turbo",
      /whisper/i,
      "workers-ai",
      "Workers AI",
    ],
  ] as const)("saves only supported Models for %s (%s, %s)", async (type, title, id, label, source, name) => {
    const provider = vendor({
      vendor: source,
      label: name,
      models: [id, "@cf/example/unsupported"].map((model) => ({ id: model, type, enabled: true })),
    });
    const { setModelSlots } = open(`&show=advanced&slot=${type}`, { vendors: [provider] });
    const dialog = within(await picker(title));
    expect(dialog.queryByRole("radio", { name: /unsupported/i })).toBeNull();
    fireEvent.click(dialog.getByRole("radio", { name: label }));
    await waitFor(() =>
      expect(setModelSlots).toHaveBeenLastCalledWith({
        ...SLOTS,
        advanced: { [type]: { model: { vendor: source, model: id } } },
      }),
    );
  });

  it("selects a Speech Model of ElevenLabs, and offers no Model of OpenAI (#268)", async () => {
    const { setModelSlots } = open("&show=advanced", { vendors: [SPEAKS, ELEVEN], listSpeechVoices: async () => [] });
    fireEvent.click(await card(/^Speech model.*Reads answers aloud\./));
    const dialog = within(await picker("Speech model"));
    expect(dialog.getByText(/^The answer goes to the provider of this model\./)).toBeTruthy();
    expect(names(dialog, "Providers")).toEqual(["Favorites", "ElevenLabs"]);
    fireEvent.change(dialog.getByPlaceholderText("Search models"), { target: { value: "tts" } });
    expect(dialog.getByText("No models match")).toBeTruthy();
    fireEvent.click(dialog.getByRole("button", { name: "Clear search" }));
    fireEvent.click(dialog.getByRole("radio", { name: /Eleven v4/ }));
    const speech = { model: { vendor: "elevenlabs", model: "eleven_v4" } };
    await waitFor(() => expect(setModelSlots).toHaveBeenLastCalledWith({ ...SLOTS, advanced: { speech } }));
  });

  it("keeps a saved Speech Model of OpenAI and its voices, and tells when it stops (#268)", async () => {
    vi.setSystemTime("2026-12-29T12:00:00Z");
    const slots = speaks("gpt-4o-mini-tts", "coral");
    const { setModelSlots } = open("&show=advanced", { vendors: [SPEAKS, ELEVEN], slots });
    const row = await card(/^Speech model/);
    expect(row.textContent).toMatch(/Stops on 6 January 2027\. Choose ElevenLabs\..*GPT-4o mini TTS.*Coral/);
    fireEvent.click(row);
    const dialog = within(await picker("Speech model"));
    expect(dialog.getByText("Stops on 6 January 2027")).toBeTruthy();
    // `tts-1` is on, but it is not the saved Model.
    expect(names(dialog, "Speech model")).toEqual(["None", expect.stringContaining("GPT-4o mini TTS")]);
    fireEvent.click(dialog.getByRole("radio", { name: "Marin" }));
    const { speech } = speaks("gpt-4o-mini-tts", "marin").advanced;
    await waitFor(() => expect(setModelSlots).toHaveBeenLastCalledWith({ ...SLOTS, advanced: { speech } }));
    expect((await card(/^Speech model/)).textContent).toContain("Marin");
    // After another choice, OpenAI and its Model go away, and the picker shows the other provider.
    fireEvent.click(dialog.getByRole("radio", { name: "ElevenLabs" }));
    fireEvent.click(dialog.getByRole("radio", { name: "OpenAI" }));
    fireEvent.click(dialog.getByRole("radio", { name: "None" }));
    await waitFor(() => expect(names(dialog, "Providers")).toEqual(["Favorites", "ElevenLabs"]));
    expect(names(dialog, "Speech model")).toEqual(["None", expect.stringContaining("Eleven v4")]);
    cleanup();
    // `tts-1` does not have this voice, so its first voice shows.
    open("&show=advanced&slot=speech", { vendors: [SPEAKS], slots: speaks("tts-1", "marin") });
    const other = within(await picker("Speech model"));
    expect(other.queryByRole("radio", { name: "Marin" })).toBeNull();
    expect(other.getByRole("radio", { name: "Alloy" }).getAttribute("aria-checked")).toBe("true");
  });

  it("tells that a saved Speech Model of OpenAI stopped, and does not remove it (#268)", async () => {
    vi.setSystemTime("2027-01-07T00:00:00Z");
    const { setModelSlots } = open("&show=advanced&slot=speech", {
      vendors: [SPEAKS, ELEVEN],
      slots: speaks("tts-1", "coral"),
    });
    const dialog = within(await picker("Speech model"));
    expect(dialog.getByText("Stopped on 6 January 2027")).toBeTruthy();
    expect(dialog.getByText("Choose an ElevenLabs model to keep Read aloud.")).toBeTruthy();
    expect(dialog.getByRole("radio", { name: /tts-1/ }).getAttribute("aria-checked")).toBe("true");
    expect(dialog.queryByRole("radiogroup", { name: "Voice" })).toBeNull();
    expect(setModelSlots).not.toHaveBeenCalled();
  });

  it.each([
    ["2026-12-29T12:00:00Z", "stops"],
    ["2027-01-07T00:00:00Z", "stopped"],
  ])("tells a User with only an OpenAI key why no Speech Model shows, at %s (#268)", async (now, word) => {
    vi.setSystemTime(now);
    open("&show=advanced&slot=speech", { vendors: [SPEAKS] });
    const dialog = within(await picker("Speech model"));
    const why = `OpenAI ${word} its speech models on 6 January 2027. Add ElevenLabs or Workers AI or Vercel AI Gateway with your own key.`;
    expect(dialog.getByText(why)).toBeTruthy();
    expect(dialog.queryByRole("radio", { name: /TTS/i })).toBeNull();
    cleanup();
    open("&show=advanced&slot=speech", { vendors: [ANTHROPIC] });
    expect(
      within(await picker("Speech model")).getByText(
        "Add ElevenLabs or Workers AI or Vercel AI Gateway with your own key.",
      ),
    ).toBeTruthy();
  });

  it("offers the voices that ElevenLabs lists for the Model, and never ElevenLabs for chat (#216)", async () => {
    const model = { vendor: "elevenlabs" as const, model: "eleven_v4" };
    const listSpeechVoices = vi.fn(async () => [{ id: "v1", name: "Ada" }]);
    const { setModelSlots } = open("&slot=speech", {
      vendors: [OPENAI, ELEVEN],
      slots: { ...SLOTS, advanced: { speech: { model } } },
      listSpeechVoices,
    });
    const dialog = within(await picker("Speech model"));
    fireEvent.click(await dialog.findByRole("radio", { name: "Ada" }));
    expect(listSpeechVoices).toHaveBeenCalledWith(model);
    expect(setModelSlots).not.toHaveBeenCalled();
    cleanup();
    open("&slot=main", { vendors: [OPENAI, ELEVEN] });
    expect(within(await picker("Main model")).queryByRole("radio", { name: "ElevenLabs" })).toBeNull();
  });

  it("selects a Decision Model on a phone", async () => {
    width.phone = true;
    const { setModelSlots } = open("&show=advanced", { vendors, slots: savedDecision("typesafe/jev-1.13") });
    fireEvent.click(await card(/^Decision model/));
    fireEvent.click(await screen.findByRole("radio", { name: /Jev 1\.16/ }));
    await waitFor(() =>
      expect(setModelSlots).toHaveBeenLastCalledWith({ ...SLOTS, advanced: { decision: { model: JEV } } }),
    );
    expect(screen.getByText("The Background model decides.")).toBeTruthy();
  });

  it("does not offer the Decision Model as the Main Model, and keeps it when another slot changes", async () => {
    const slots = { ...SLOTS, advanced: { decision: { model: JEV } } };
    const { setModelSlots } = open("&slot=main", { vendors, slots });
    const dialog = within(await picker("Main model"));
    fireEvent.click(dialog.getByRole("radio", { name: "OpenRouter" }));
    expect(dialog.queryByRole("radio", { name: /Jev/ })).toBeNull();
    fireEvent.click(dialog.getByRole("radio", { name: /chat/ }));
    await waitFor(() => expect(setModelSlots.mock.lastCall![0].advanced).toEqual(slots.advanced));
  });

  it("asks for a provider when no provider has Decision Models", async () => {
    open("&slot=decision", { slots: savedDecision(JEV.model) });
    const dialog = within(await picker("Decision model"));
    expect(dialog.getByText("Add OpenRouter with your own key.")).toBeTruthy();
  });

  it("shows the Decision Model as in use on the page of its provider", async () => {
    open("&provider=openrouter&q=jev-1.16", { vendors, slots: { ...SLOTS, advanced: { decision: { model: JEV } } } });
    expect(await screen.findByText("In use")).toBeTruthy();
    expect(screen.queryByRole("switch", { name: "Jev 1.16" })).toBeNull();
  });
});

describe("Provider Model release-date order (#500)", () => {
  const names = (dialog: HTMLElement, group = "Main model") =>
    within(within(dialog).getByRole("radiogroup", { name: group }))
      .getAllByRole("radio")
      .map((r) => r.textContent);

  it("orders favorites, selected, active newest-to-oldest, undated by name, Stops soon, then Stopped", async () => {
    vi.setSystemTime("2026-12-29T12:00:00Z");
    const mixed = vendor({
      vendor: "openai",
      label: "OpenAI",
      models: [
        { id: "gpt-5-mini", enabled: true }, // Stopped (2026-12-11)
        { id: "gpt-4o", enabled: true }, // Stops soon (2027-01-14)
        { id: "gpt-4.1", enabled: true }, // Stops soon (2027-01-14)
        { id: "gpt-zeta", enabled: true }, // Undated
        { id: "gpt-alpha", enabled: true }, // Undated
        { id: "gpt-5.4", enabled: true }, // 2026-03-05
        { id: "gpt-6.3-astra", enabled: true }, // 2026-12-11
        { id: "gpt-5.5", enabled: true }, // 2026-04-23
      ],
    });
    const { setModelSlots, setModelFavorite } = open("&slot=main", {
      vendors: [mixed],
      slots: { ...SLOTS, main: { model: { vendor: "openai", model: "gpt-5-mini" }, effort: "high" } },
      favorites: [{ vendor: "openai", model: "gpt-4o" }],
    });
    const dialog = await picker("Main model");
    await within(dialog).findByRole("button", { name: "Remove OpenAI gpt-4o from favorites" });
    expect(names(dialog)).toEqual([
      "gpt-4oStops soon",
      "GPT-5 miniStopped",
      "gpt-6.3-astra",
      "GPT-5.5",
      "gpt-5.4",
      "gpt-alpha",
      "gpt-zeta",
      "gpt-4.1Stops soon",
    ]);
    expect(setModelSlots).not.toHaveBeenCalled();
    expect(setModelFavorite).not.toHaveBeenCalled();
  });

  it("groups Search and Favorites by provider first, then uses the same order", async () => {
    vi.setSystemTime("2026-12-29T12:00:00Z");
    const openai = vendor({
      vendor: "openai",
      label: "OpenAI",
      models: [
        { id: "gpt-5.4", enabled: true },
        { id: "gpt-6.3-astra", enabled: true },
      ],
    });
    const anthropic = vendor({
      vendor: "anthropic",
      label: "Anthropic",
      models: [
        { id: "claude-sonnet-5-5", enabled: true },
        { id: "claude-opus-5-6", enabled: true },
      ],
    });
    open("&slot=main", {
      vendors: [openai, anthropic],
      slots: { ...SLOTS, main: { model: { vendor: "openai", model: "gpt-5.4" }, effort: "high" } },
      favorites: [
        { vendor: "anthropic", model: "claude-sonnet-5-5" },
        { vendor: "openai", model: "gpt-6.3-astra" },
      ],
    });
    const dialog = await picker("Main model");
    await within(dialog).findByRole("button", { name: "Remove OpenAI gpt-6.3-astra from favorites" });
    // Search matches both providers ("5"): OpenAI models stay together before Anthropic models.
    const search = within(dialog).getByRole("searchbox", { name: "Search models" });
    fireEvent.change(search, { target: { value: "5" } });
    expect(names(dialog)).toEqual(["gpt-5.4", "Sonnet 5.5", "Opus 5.6"]);
    // Favorites also keep OpenAI before Anthropic.
    fireEvent.change(search, { target: { value: "" } });
    fireEvent.click(within(dialog).getByRole("radio", { name: "Favorites" }));
    expect(names(dialog)).toEqual(["gpt-6.3-astra", "Sonnet 5.5"]);
  });

  it("hides special variants from the unsearched provider list, but search finds them", async () => {
    vi.setSystemTime("2026-12-29T12:00:00Z");
    const openai = vendor({
      vendor: "openai",
      label: "OpenAI",
      models: [
        { id: "gpt-6.3-astra-healthcare", enabled: true },
        { id: "gpt-6.3-astra", enabled: true },
        { id: "gpt-5.5", enabled: true },
      ],
    });
    open("&slot=main", {
      vendors: [openai],
      slots: { ...SLOTS, main: { model: { vendor: "openai", model: "gpt-5.5" }, effort: "high" } },
    });
    const dialog = await picker("Main model");
    expect(names(dialog)).toEqual(["GPT-5.5", "gpt-6.3-astra"]);
    const search = within(dialog).getByRole("searchbox", { name: "Search models" });
    fireEvent.change(search, { target: { value: "healthcare" } });
    expect(names(dialog)).toEqual(["gpt-6.3-astra-healthcare"]);
  });

  it("does not jump when the remote catalog arrives or when a Model is selected while open", async () => {
    vi.setSystemTime("2026-12-29T12:00:00Z");
    let resolveCatalog!: (catalog: Record<string, { effort: null; released?: string }>) => void;
    const getModelCatalog = () =>
      new Promise<Record<string, { effort: null; released?: string }>>((resolve) => {
        resolveCatalog = resolve;
      });
    const openai = vendor({
      vendor: "openai",
      label: "OpenAI",
      models: [
        { id: "gpt-5.4", enabled: true },
        { id: "gpt-5.5", enabled: true },
        { id: "gpt-6.3-astra", enabled: true },
      ],
    });
    open("&slot=main", {
      vendors: [openai],
      slots: { ...SLOTS, main: { model: { vendor: "openai", model: "gpt-6.3-astra" }, effort: "high" } },
      getModelCatalog,
    });
    const dialog = await picker("Main model");
    const before = names(dialog);
    expect(before).toEqual(["gpt-6.3-astra", "GPT-5.5", "gpt-5.4"]);
    // Remote catalog arrives with a newer date for gpt-5.4: list does not jump while open.
    resolveCatalog({ "openai/gpt-5.4": { effort: null, released: "2026-12-28" } });
    await waitFor(() => expect(within(dialog).getByText("No effort")).toBeTruthy());
    expect(names(dialog)).toEqual(before);
    // Selecting gpt-5.4 highlights it without jumping it to the top while open.
    fireEvent.click(within(dialog).getByRole("radio", { name: /gpt-5\.4/ }));
    await waitFor(() =>
      expect(
        within(dialog)
          .getByRole("radio", { name: /gpt-5\.4/ })
          .getAttribute("aria-checked"),
      ).toBe("true"),
    );
    expect(names(dialog)).toEqual(before);
  });

  it("uses live-list release dates for OpenRouter and keeps keyboard movement in sorted order", async () => {
    vi.setSystemTime("2026-12-29T12:00:00Z");
    const openrouter = vendor({
      vendor: "openrouter",
      label: "OpenRouter",
      models: [
        { id: "acme/older", enabled: true, released: "2025-05-01" },
        { id: "acme/newest", enabled: true, released: "2026-12-20" },
        { id: "acme/undated", enabled: true },
      ],
    });
    open("&slot=main", {
      vendors: [openrouter],
      slots: { ...SLOTS, main: { model: { vendor: "openrouter", model: "acme/newest" }, effort: "high" } },
    });
    const dialog = await picker("Main model");
    expect(names(dialog)).toEqual(["newest", "older", "undated"]);
    const group = within(dialog).getByRole("radiogroup", { name: "Main model" });
    const radios = within(group).getAllByRole("radio");
    radios[0]!.focus();
    fireEvent.keyDown(radios[0]!, { key: "ArrowDown" });
    await waitFor(() => expect(document.activeElement).toBe(radios[1]));
    fireEvent.keyDown(radios[1]!, { key: "ArrowDown" });
    await waitFor(() => expect(document.activeElement).toBe(radios[2]));
    expect(radios[0]!.getAttribute("aria-checked")).toBe("true");
  });

  it("uses the same order on mobile", async () => {
    width.phone = true;
    vi.setSystemTime("2026-12-29T12:00:00Z");
    const openai = vendor({
      vendor: "openai",
      label: "OpenAI",
      models: [
        { id: "gpt-5.4", enabled: true },
        { id: "gpt-6.3-astra", enabled: true },
        { id: "gpt-5.5", enabled: true },
      ],
    });
    open("&slot=main", {
      vendors: [openai],
      slots: { ...SLOTS, main: { model: { vendor: "openai", model: "gpt-5.4" }, effort: "high" } },
    });
    const drawer = await picker("Main model");
    expect(names(drawer)).toEqual(["gpt-5.4", "gpt-6.3-astra", "GPT-5.5"]);
  });
});
