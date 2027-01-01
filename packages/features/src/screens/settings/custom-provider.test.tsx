// @vitest-environment jsdom
import { customModelRef, type CustomProviderResult, type ModelSlots, type VendorEntry } from "@duckbot/domain";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { SettingsHost } from "./settings-host";
import { BOT, MemoryNavigation, NOW, Providers, USER, fakeClient, stubDom } from "./test-utils";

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
afterEach(cleanup);

const A = "custom_aaaaaaaaaaaaaaaa";
const B = "custom_bbbbbbbbbbbbbbbb";
const KEY = "fake-custom-key-0001";
const custom = (provider: string, label: string, more: Partial<VendorEntry> = {}): VendorEntry => ({
  vendor: "openai-compatible",
  provider,
  label,
  baseUrl: `https://${provider.at(-1)}.example.com/v1`,
  models: [
    { id: `${provider}/deepseek-ai/DeepSeek-V4`, enabled: true, effort: ["low", "high"] },
    { id: `${provider}/llama`, enabled: false },
  ],
  hasKey: true,
  keyHint: "••••0001",
  usedBySlots: [],
  createdAt: NOW,
  ...more,
});
const TWO = [custom(A, "Together AI"), custom(B, "Fireworks")];
const EMPTY: ModelSlots = { main: null, background: null, backup: null };

function open(
  search: string,
  {
    vendors = [] as VendorEntry[],
    slots = EMPTY,
    ...methods
  }: Record<string, unknown> & { vendors?: VendorEntry[]; slots?: ModelSlots } = {},
) {
  let saved = slots;
  const href = { current: "" };
  const setModelSlots = vi.fn(async (next: ModelSlots) => (saved = next));
  const updateVendor = vi.fn(async () => vendors);
  const cancelCustomProvider = vi.fn(async () => ({ cancelled: true }));
  const client = fakeClient({
    listVendors: async () => vendors,
    getModelSlots: async () => saved,
    setModelSlots,
    updateVendor,
    cancelCustomProvider,
    getModelFavorites: async () => [],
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
  return { href, setModelSlots, updateVendor, cancelCustomProvider };
}
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const fill = () => {
  type("Name", "Together AI");
  type("Address", "https://a.example.com/v1");
  type("Key", KEY);
};
const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });

describe.each([false, true])("Add your own provider (phone: %s)", (phone) => {
  beforeEach(() => {
    width.phone = phone;
  });

  it("identifies a custom provider with a globe and a label in Models", async () => {
    open("", { vendors: TWO });
    const row = await screen.findByRole("button", { name: /Together AI.*1 model on · Custom/ });
    expect(row.querySelector("svg.lucide-globe")).toBeTruthy();
  });

  it("connects one time, and opens the new provider", async () => {
    let answer!: (result: CustomProviderResult) => void;
    const addCustomProvider = vi.fn(
      (_body: unknown) => new Promise<CustomProviderResult>((resolve) => (answer = resolve)),
    );
    const { href } = open("&add=provider", { addCustomProvider });
    fireEvent.click(await screen.findByRole("button", { name: "Add Custom provider" }));
    await screen.findByText("Works with any OpenAI-compatible server.");
    expect(button("Connect").disabled).toBe(true);
    fill();
    fireEvent.click(button("Connect"));
    const connecting = await screen.findByRole("button", { name: "Connecting…" });
    fireEvent.click(connecting);
    fireEvent.keyDown(screen.getByLabelText("Address"), { key: "Enter" });
    expect(addCustomProvider).toHaveBeenCalledTimes(1);
    expect(addCustomProvider.mock.calls[0]![0]).toMatchObject({
      name: "Together AI",
      baseUrl: "https://a.example.com/v1",
      key: KEY,
    });
    answer({ status: "saved", id: A, vendors: TWO });
    await waitFor(() => expect(href.current).toContain(`provider=${A}`));
    expect(screen.queryByText("Discard your changes?")).toBeNull();
    expect(document.body.innerHTML).not.toContain(KEY);
  });

  it.each([
    ["Address", "address", "We can’t reach this address. Check it and try again."],
    ["Key", "key", "This key was refused. Check it and try again."],
  ] as const)("shows the error below %s, and keeps the text", async (label, field, message) => {
    const addCustomProvider = vi.fn(async () => ({ status: "failed" as const, field, message }));
    const { href } = open("&add=custom", { addCustomProvider });
    await screen.findByLabelText("Name");
    fill();
    fireEvent.click(button("Connect"));
    const error = await screen.findByText(message);
    const input = screen.getByLabelText<HTMLInputElement>(label);
    expect(input.getAttribute("aria-describedby")).toBe(error.closest("[id]")!.id);
    expect(screen.getByLabelText<HTMLInputElement>("Name").value).toBe("Together AI");
    expect(screen.getByLabelText<HTMLInputElement>("Key").value).toBe(KEY);
    expect(href.current).toContain("add=custom");
    // The key is still there, so the next try needs no new text.
    fireEvent.click(button("Try again"));
    await waitFor(() => expect(addCustomProvider).toHaveBeenCalledTimes(2));
  });

  it("stops the test with Cancel, and keeps the form", async () => {
    const addCustomProvider = vi.fn((_body: { attempt: string }) => new Promise<CustomProviderResult>(() => undefined));
    const { cancelCustomProvider } = open("&add=custom", { addCustomProvider });
    await screen.findByLabelText("Name");
    fill();
    fireEvent.click(button("Connect"));
    await screen.findByRole("button", { name: "Connecting…" });
    fireEvent.click(button("Cancel"));
    await waitFor(() => expect(button("Connect").disabled).toBe(false));
    expect(cancelCustomProvider).toHaveBeenCalledWith(addCustomProvider.mock.calls[0]![0].attempt);
    expect(screen.getByLabelText<HTMLInputElement>("Key").value).toBe(KEY);
  });
});

describe("the page of a custom provider", () => {
  it("shows its address, its key and the levels of each Model", async () => {
    open(`&provider=${A}`, { vendors: TWO });
    expect(await screen.findByText("a.example.com/v1")).toBeTruthy();
    expect(screen.getAllByText("Your own provider")).toHaveLength(1);
    expect(screen.queryByText("Chat models")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Add a model" }));
    await screen.findByText("Copy the ID from your provider.");
    fireEvent.click(button("Cancel"));
    expect(screen.getByText("••••0001")).toBeTruthy();
    expect(await screen.findByText("deepseek-ai/DeepSeek-V4 · 2 effort levels")).toBeTruthy();
    expect(screen.getByText("No effort")).toBeTruthy();
    expect(document.body.textContent).not.toContain(A);
  });

  it("asks for a key only when the host changes", async () => {
    const changeCustomProvider = vi.fn(async (_id: string, _body: object) => ({
      status: "saved" as const,
      id: A,
      vendors: TWO,
    }));
    open(`&provider=${A}`, { vendors: TWO, changeCustomProvider });
    fireEvent.click(await screen.findByRole("button", { name: "Change address" }));
    await screen.findByLabelText("Address");
    type("Address", "https://a.example.com/v2");
    expect(screen.queryByLabelText("Key")).toBeNull();
    type("Address", "https://new.example.com/v1");
    expect(screen.getByText("This is a different server, so it needs its own key.")).toBeTruthy();
    expect(button("Save").disabled).toBe(true);
    type("Key", KEY);
    fireEvent.click(button("Save"));
    await waitFor(() => expect(screen.queryByLabelText("Address")).toBeNull());
    expect(changeCustomProvider).toHaveBeenCalledWith(
      A,
      expect.objectContaining({ name: "Together AI", baseUrl: "https://new.example.com/v1", key: KEY }),
    );
  });

  it("adds a Model by its ID with its levels", async () => {
    const { updateVendor, href } = open(`&provider=${A}`, { vendors: TWO });
    fireEvent.click(await screen.findByRole("button", { name: /Add it by its ID/ }));
    await screen.findByText("Copy the ID from your provider.");
    expect(href.current).toContain("add=model");
    type("Model ID", "my model");
    expect(screen.getByText("Enter a model ID without spaces.")).toBeTruthy();
    type("Model ID", "my-model");
    for (const level of ["Max", "Low"]) fireEvent.click(screen.getByRole("button", { name: level }));
    fireEvent.click(button("Add model"));
    await waitFor(() =>
      expect(updateVendor).toHaveBeenCalledWith(A, {
        models: [{ id: `${A}/my-model`, enabled: true, effort: ["low", "max"] }, ...TWO[0]!.models],
      }),
    );
    await waitFor(() => expect(href.current).not.toContain("add=model"));
    expect(screen.queryByText("Discard your changes?")).toBeNull();
  });
});

describe("two custom providers in the picker", () => {
  it("have their own list, and the choice names its provider", async () => {
    const { setModelSlots } = open("&slot=main", {
      vendors: TWO,
      slots: { ...EMPTY, main: { model: customModelRef(A, "deepseek-ai/DeepSeek-V4"), effort: "high" } },
    });
    const picker = await screen.findByRole("dialog", { name: "Main model" });
    const effort = within(picker).getByRole("radiogroup", { name: "Main model effort" });
    await waitFor(() =>
      expect(
        within(effort)
          .getAllByRole("radio")
          .map((r) => r.getAttribute("aria-label")),
      ).toEqual(["Low", "High"]),
    );
    fireEvent.click(within(picker).getByRole("radio", { name: "Fireworks" }));
    fireEvent.click(within(picker).getByRole("radio", { name: /DeepSeek-V4/ }));
    await waitFor(() => expect(setModelSlots).toHaveBeenCalled());
    expect(setModelSlots.mock.calls[0]![0].main).toMatchObject({
      model: { vendor: "openai-compatible", model: `${B}/deepseek-ai/DeepSeek-V4` },
    });
  });

  it("open from their own rows", async () => {
    const { href } = open("", { vendors: TWO });
    fireEvent.click(await screen.findByText("Fireworks"));
    await waitFor(() => expect(href.current).toContain(`provider=${B}`));
  });
});
