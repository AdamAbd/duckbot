import { createApiClient, type ApiClient } from "@duckbot/data";
import { MODEL_KEY_BINDINGS } from "@duckbot/domain";
import { afterAll, beforeAll, beforeEach, expect, it } from "vite-plus/test";
import { openBrowser, type Browser } from "./f1-browser";
import { startServers, type Servers } from "./servers";

/**
 * The Model picker with favorites (M36-1), `Extra` and Fast (M36-2), the remote Model catalog (Effort-2), and the Models of a
 * provider by type (M37-1) in a real browser: Settings, the Bot Panel, and a phone.
 */

const BOT = "chief-of-staff";
const email = `model-picker-${Date.now()}@example.com`;
const password = "password-e2e-1234";
const gpt = (model: string) => ({ vendor: "openai", model }) as const;
const MANY = Array.from({ length: 30 }, (_, i) => `sample-model-${i + 1}`);
const MAIN = { model: gpt("gpt-5.5"), effort: "high" } as const;

/** The remote Model catalog, with a Model that the snapshot does not have. */
const CATALOG_PORT = 4391;
const catalogRequests: Request[] = [];
const catalog = {
  version: 1,
  models: { "google/nova-1": { effort: { low: "low", high: "high" }, suggested: true } },
};

let servers: Servers;
let b: Browser;
let api: ApiClient;

const PICKER = `document.querySelector('[data-slot="popover-content"][data-open], [data-slot="drawer-content"][data-state="open"]')`;
/** The names of the Models in the open picker, from top to bottom. */
const rows = (title: string) =>
  `[...(${PICKER}?.querySelectorAll('[role="radiogroup"][aria-label="${title}"] [role="radio"]') ?? [])].map(__name)`;
const button = (name: string) =>
  `[...(${PICKER}?.querySelectorAll("button") ?? [])].find((e) => __name(e) === ${JSON.stringify(name)})`;
const press = (name: string) => b.waitFor(`(() => { const e = ${button(name)}; e?.click(); return !!e; })()`);
const SEARCH = 'input[aria-label="Search models"]';
const main = async () => (await api.getModelSlots()).main;

beforeAll(async () => {
  servers = await startServers({
    webPort: 3191,
    emulatePort: 4191,
    fakePort: 4291,
    env: { MODEL_CATALOG_URL: `http://localhost:${CATALOG_PORT}/models.json` },
    extraServers: [
      {
        port: CATALOG_PORT,
        handle: async (request) => {
          catalogRequests.push(request);
          return Response.json(catalog);
        },
      },
    ],
  });
  b = openBrowser(`model-picker-${process.pid}`);
  let token: string | null = null;
  api = createApiClient({
    baseUrl: servers.webUrl,
    auth: { kind: "bearer", getToken: () => token, onToken: (next) => void (token = next) },
    fetch: (input, init) => {
      const headers = new Headers(init?.headers);
      headers.set("origin", servers.webUrl);
      return fetch(input, { ...init, headers });
    },
  });
  await api.signUpEmail({ name: "Alex Adams", email, password });
  await api.addVendor({ vendor: "openai", models: ["gpt-5.5", "gpt-4.1", ...MANY] });
  await api.addVendor({ vendor: "anthropic", models: ["claude-opus-5-5"] });
  await api.addVendor({ vendor: "google", models: ["gemini-3-pro", "gemini-3-pro-image", "gemini-3.8-flash-tts"] });
  await api.saveSecret({
    name: "GOOGLE_API_KEY",
    kind: "model-key",
    vendor: "google",
    binding: MODEL_KEY_BINDINGS.google,
    value: "sample-google-key-0001",
  });
  await api.saveSecret({
    name: "OPENAI_API_KEY",
    kind: "model-key",
    vendor: "openai",
    binding: MODEL_KEY_BINDINGS.openai,
    value: "sample-openai-key-0001",
  });
  await api.setModelSlots({ main: MAIN, background: null, backup: null });
  await api.applyOnboarding({ action: "skip" });
  b.open(`${servers.webUrl}/sign-in`);
  b.waitText("Sign in to Duck Bot", 90_000);
  b.fill("input[type=email]", email);
  b.fill("input[type=password]", password);
  b.clickButton("Sign in");
  b.waitFor(`!location.pathname.startsWith("/sign-in")`, 60_000);
}, 180_000);

beforeEach(async () => {
  await api.setModelSlots({ main: MAIN, background: null, backup: null });
  for (const model of await api.getModelFavorites()) await api.setModelFavorite({ model, favorite: false });
});

afterAll(() => {
  b?.close();
  servers?.stop();
});

it("Settings: search and a star change no Model, and the favorite is first after a reload", async () => {
  const page = `${servers.webUrl}/chat/${BOT}?settings=models&slot=main`;
  b.open(page);
  b.waitFor(`${rows("Main model")}[0]?.includes("GPT-5.5")`, 60_000);
  const field = `document.querySelector('${SEARCH}').closest('[data-slot="input-group"]')`;
  expect(b.js(`getComputedStyle(${field}).borderTopWidth`)).toBe("0px");
  expect(b.js(`getComputedStyle(${field}).backgroundColor`)).toBe("rgb(231, 231, 228)");
  expect(b.js(`${field}.offsetHeight`)).toBe(36);
  b.fill(SEARCH, "gpt 4.1");
  b.waitFor(`${rows("Main model")}.length === 1`);
  press("Add OpenAI gpt-4.1 to favorites");
  b.waitFor(`!!${button("Remove OpenAI gpt-4.1 from favorites")}`);
  b.fill(SEARCH, "no such model");
  press("Clear search");
  b.waitFor(`${rows("Main model")}.length > 2`);
  await expect.poll(() => api.getModelFavorites(), { timeout: 15_000 }).toEqual([gpt("gpt-4.1")]);
  expect(await main()).toEqual(MAIN);

  b.open(page);
  b.waitFor(`${rows("Main model")}[0]?.includes("gpt-4.1")`, 60_000);
  press("Favorites");
  b.waitFor(`${rows("Main model")}.length === 1`);
  // The provider has no key: its Model is visible, and the User cannot select it.
  press("Anthropic");
  b.waitFor(`${rows("Main model")}.join().includes("Opus 5.5")`);
  expect(
    b.js<boolean>(`${PICKER}.querySelector('[role="radiogroup"][aria-label="Main model"] [role="radio"]').disabled`),
  ).toBe(true);
});

it("Settings: a new Model of the remote catalog is in the picker with its Effort levels", async () => {
  // The server reads the file in the background, so its first answers can have only the snapshot.
  await expect
    .poll(async () => (await api.getModelCatalog())["google/nova-1"], { timeout: 90_000, interval: 2_000 })
    .toEqual(catalog.models["google/nova-1"]);
  b.open(`${servers.webUrl}/chat/${BOT}?settings=models&slot=main`);
  b.waitFor(`${rows("Main model")}.length > 0`, 60_000);
  press("Google");
  b.waitFor(`${rows("Main model")}.join().includes("nova-1")`);
  b.js(
    `([...${PICKER}.querySelectorAll('[role="radiogroup"][aria-label="Main model"] [role="radio"]')].find((e) => __name(e).includes("nova-1")).click(), true)`,
  );
  await expect
    .poll(main, { timeout: 15_000 })
    .toEqual({ model: { vendor: "google", model: "nova-1" }, effort: "high" });
  b.waitFor(`${rows("Main model effort")}.join() === "Low,High"`);

  expect(catalogRequests.length).toBeGreaterThan(0);
  for (const request of catalogRequests) {
    expect(request.method).toBe("GET");
    for (const name of ["authorization", "cookie", "x-api-key", "origin", "referer"])
      expect(request.headers.get(name)).toBeNull();
    const headers = JSON.stringify([...request.headers]);
    expect(headers).not.toContain("sample-");
    expect(headers).not.toContain(email);
  }
});

it("Settings: Extra and Fast are saved, and a Model without them shows neither", async () => {
  const page = `${servers.webUrl}/chat/${BOT}?settings=models&slot=main`;
  const select = (group: string, name: string) =>
    b.waitFor(
      `(() => { const e = [...(${PICKER}?.querySelectorAll('[role="radiogroup"][aria-label="${group}"] [role="radio"]') ?? [])].find((x) => __name(x) === "${name}"); e?.click(); return !!e; })()`,
    );
  const card = `[...document.querySelectorAll("button")].find((e) => e.textContent.startsWith("Main model"))`;
  b.open(page);
  b.waitFor(`${rows("Main model effort")}.join() === "Low,Medium,High,Extra"`, 60_000);
  expect(b.js<string[]>(rows("Main model speed"))).toEqual(["Standard", "Fast"]);
  select("Main model effort", "Extra");
  select("Main model speed", "Fast");
  await expect.poll(main, { timeout: 15_000 }).toEqual({ ...MAIN, exactEffort: "extra", speed: "fast" });

  b.open(page);
  b.waitFor(`/Extra\\s*Fast/.test(${card}?.textContent) && !!${card}.querySelector(".lucide-zap")`, 60_000);
  // The first sample Model is not in the Model catalog.
  b.js(
    `([...${PICKER}.querySelectorAll('[role="radiogroup"][aria-label="Main model"] [role="radio"]')].find((e) => __name(e).endsWith("${MANY[0]}")).click(), true)`,
  );
  await expect.poll(async () => (await main())?.model.model, { timeout: 15_000 }).toBe(MANY[0]);
  b.waitFor(`${card}.textContent.includes("No effort") && !${card}.textContent.includes("Fast")`);
  expect(b.js<string[]>(rows("Main model effort"))).toEqual([]);
  expect(b.js<string[]>(rows("Main model speed"))).toEqual([]);
  expect((await main())?.speed).toBeUndefined();
});

it("Settings: a provider shows its Models by type, and only chat Models are in the picker", async () => {
  const google = async () => (await api.listVendors()).find((v) => v.vendor === "google")!;
  const tab = (label: string) =>
    `[...document.querySelectorAll('[role="tab"]')].find((e) => __visible(e) && e.textContent.startsWith("${label} "))`;
  const group = (label: string) =>
    `[...document.querySelectorAll('[data-slot="collapsible-trigger"][aria-expanded]')].find((e) => __visible(e) && e.textContent.startsWith("${label}"))`;
  const paint = `document.querySelector('[role="switch"][aria-label="gemini-3-pro-image"]')`;
  b.open(`${servers.webUrl}/chat/${BOT}?settings=models&provider=google`);
  b.waitFor(`${group("Chat")}?.ariaExpanded === "true"`, 60_000);
  b.waitFor(`${group("Image")}.textContent === "Image0 of 1 on" && ${group("Image")}.ariaExpanded === "false"`);
  b.waitFor(`${group("Speech")}.textContent === "Speech0 of 1 on"`);
  expect(b.js<boolean>(`!${group("Transcription")} && !${group("Decision")}`)).toBe(true);

  b.fill(SEARCH, "gemini-3-pro-image");
  b.waitFor(`${tab("All")}?.textContent === "All 1" && ${group("Image")}?.ariaExpanded === "true"`);
  b.waitFor(`(() => { const e = ${paint}; if (!e || e.disabled) return false; e.click(); return true; })()`);
  await expect
    .poll(async () => (await google()).models.find((m) => m.id === "gemini-3-pro-image")?.enabled, { timeout: 15_000 })
    .toBe(true);
  b.fill(SEARCH, "no such model");
  b.waitText("No models match");
  b.clickButton("Clear search");
  b.waitFor(`${group("Image")}?.textContent === "Image1 of 1 on"`);
  b.js(`(${tab("Off")}.click(), true)`);
  b.waitFor(
    `location.search.includes("show=off") && !${group("Image")} && ${group("Speech")}?.ariaExpanded === "true"`,
  );

  // The picture Model is on, but it cannot be the Main Model.
  b.open(`${servers.webUrl}/chat/${BOT}?settings=models&slot=main`);
  b.waitFor(`${rows("Main model")}.length > 0`, 60_000);
  press("Google");
  b.waitFor(`${rows("Main model")}.join().includes("Gemini 3 Pro")`);
  expect(b.js<string[]>(rows("Main model")).join()).not.toMatch(/image|tts/);
  const model = { vendor: "google", model: "gemini-3-pro-image" } as const;
  await expect(
    api.setModelSlots({ main: { model, effort: "medium" }, background: null, backup: null }),
  ).rejects.toMatchObject({ status: 409, code: "conflict" });
  expect(await main()).toEqual(MAIN);

  await api.setModelSlots({
    main: { model: { vendor: "google", model: "gemini-3-pro" }, effort: "high" },
    background: null,
    backup: null,
  });
  b.open(`${servers.webUrl}/chat/${BOT}?settings=models&provider=google`);
  b.waitText("In use", 60_000);
  expect(b.js<boolean>(`!document.querySelector('[role="switch"][aria-label="Gemini 3 Pro"]')`)).toBe(true);
});

it("Bot Panel: each card opens the picker with the favorites of the account", async () => {
  await api.setModelFavorite({ model: gpt("gpt-4.1"), favorite: true });
  b.open(`${servers.webUrl}/chat/${BOT}?panel=profile&view=models`);
  b.waitText("Default uses your choice in Settings.", 60_000);
  for (const title of ["Main model", "Background model", "Backup model"]) {
    b.waitFor(
      `(() => { const e = [...document.querySelectorAll("button")].find((x) => __visible(x) && x.textContent.startsWith("${title}")); e?.click(); return !!e; })()`,
    );
    b.waitFor(`${rows(title)}.length > 0`);
    press("Favorites");
    b.waitFor(`${rows(title)}.length === 2 && ${rows(title)}[1].includes("gpt-4.1")`);
    expect(b.js<string[]>(rows(title))[0]).toBe("Default");
    b.press("Escape");
    b.waitFor(`!${PICKER}`);
  }
});

it("phone: the picker is a sheet, and the User can scroll to the last Model and select it", async () => {
  // OpenAI stops gpt-4.1, so the list would end with it. As a favorite, it is at the top.
  await api.setModelFavorite({ model: gpt("gpt-4.1"), favorite: true });
  b.viewport(360, 640);
  b.open(`${servers.webUrl}/chat/${BOT}?settings=models&slot=main`);
  b.waitFor(`${rows("Main model")}.length === ${MANY.length + 2}`, 60_000);
  expect(b.js<string>(`${PICKER}.dataset.slot`)).toBe("drawer-content");
  const last = `[...${PICKER}.querySelectorAll('[role="radiogroup"][aria-label="Main model"] [role="radio"]')].at(-1)`;
  const inView = `(() => { const r = ${last}.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight && document.elementFromPoint(r.left + 60, r.top + r.height / 2)?.closest('[role="radio"]') === ${last}; })()`;
  // The sheet slides in from below.
  b.waitFor(`${PICKER}.getBoundingClientRect().bottom <= innerHeight + 1`);
  expect(b.js<boolean>(inView)).toBe(false);
  // Only a box that scrolls can move the row: the page behind the sheet is locked.
  b.js(`(() => {
    let box = ${last}.parentElement;
    while (box && !(/auto|scroll/.test(getComputedStyle(box).overflowY) && box.scrollHeight > box.clientHeight)) box = box.parentElement;
    if (!${PICKER}.contains(box)) throw new Error("The sheet does not scroll");
    box.scrollTop += ${last}.getBoundingClientRect().bottom - box.getBoundingClientRect().bottom + 20;
    return true;
  })()`);
  b.waitFor(inView);
  b.js(`(${last}.click(), true)`);
  await expect.poll(async () => (await main())?.model.model, { timeout: 15_000 }).toBe("sample-model-9");
});

it("keeps both narrow Model searches on a borderless gray track", () => {
  b.viewport(390, 844);
  for (const page of ["", "&provider=google"]) {
    b.open(`${servers.webUrl}/chat/${BOT}?settings=models${page}`);
    b.waitFor(`!!document.querySelector('${SEARCH}')`, 60_000);
    const field = `document.querySelector('${SEARCH}').closest('[data-slot="input-group"]')`;
    expect.soft(b.js(`getComputedStyle(${field}).borderTopWidth`), page).toBe("0px");
    expect.soft(b.js(`getComputedStyle(${field}).backgroundColor`), page).toBe("rgb(231, 231, 228)");
  }
});

it("G2 aligns Settings navigation, Model Slots and provider rows at 1440 px", () => {
  b.viewport(1440, 900);
  b.open(`${servers.webUrl}/chat/${BOT}?settings=models`);
  b.waitText("Main model");
  b.waitFor(`document.querySelector('[data-testid="settings"]')?.getAnimations().length === 0`);
  const layout = b.js<number[]>(`(() => {
    const modal = document.querySelector('[data-testid="settings"]');
    const search = modal.querySelector('input[type="search"]').closest('[data-slot="input-group"]');
    const tab = modal.querySelector('nav button');
    const slot = [...modal.querySelectorAll("button")].find(e => e.innerText.includes("Main model"));
    const providers = modal.querySelectorAll('[role="listitem"]');
    return [search.getBoundingClientRect().y, search.offsetWidth, tab.getBoundingClientRect().y,
      slot.offsetHeight, slot.querySelector("svg").getBoundingClientRect().width,
      providers[2].getBoundingClientRect().y - providers[0].getBoundingClientRect().y];
  })()`);
  expect(layout).toEqual([55, 196, 131, 171, 20, 69]);
});
