import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { MODEL_CATALOG, ModelCatalogFile, modelMaxInput, supportedEfforts } from "@duckbot/domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { MODEL_CATALOG_CHECK_KEY, MODEL_CATALOG_KEY, readModelCatalog } from "./remote-catalog";

const URL_A = "https://catalog.example.com/models.json";
const NOVA = { effort: { low: "low", high: "high" }, suggested: true };
const file = (models: Record<string, unknown> = { "openai/nova-1": NOVA }) => ({ version: 1, models });

const store = new Map<string, string>();
const KV = {
  get: vi.fn(async (key: string) => store.get(key) ?? null),
  put: vi.fn(async (key: string, value: string, _options?: { expirationTtl?: number }) => void store.set(key, value)),
};
const request = vi.fn<typeof fetch>();
const logged: string[] = [];

beforeEach(() => {
  store.clear();
  vi.clearAllMocks();
  request.mockImplementation(async () => Response.json(file()));
  vi.stubGlobal("fetch", request);
  logged.length = 0;
  for (const method of ["log", "info", "warn", "error"] as const)
    vi.spyOn(console, method).mockImplementation((...args) => void logged.push(JSON.stringify(args)));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** One request of the server, and then its work in the background. */
async function read(url: string | undefined = URL_A, more: Record<string, unknown> = {}) {
  const background: Promise<void>[] = [];
  const env = { KV, MODEL_CATALOG_URL: url, ...more } as never;
  const catalog = await readModelCatalog(env, (p) => void background.push(p));
  await Promise.all(background);
  return catalog;
}
/** As if 15 minutes went by. */
const checkAgain = () => store.delete(MODEL_CATALOG_CHECK_KEY);
const nova = { vendor: "openai", model: "nova-1" } as const;

describe("remote Model catalog", () => {
  it("adds a new Model and its Effort levels without a deploy, and keeps the snapshot below it", async () => {
    expect(supportedEfforts(nova, await read())).toEqual([]);
    const catalog = await read();
    expect(supportedEfforts(nova, catalog)).toEqual(["low", "high"]);
    expect(catalog["anthropic/claude-opus-5-5"]).toEqual(MODEL_CATALOG["anthropic/claude-opus-5-5"]);

    request.mockImplementation(async () => Response.json(file({ "openai/gpt-5.5": { effort: null } })));
    checkAgain();
    await read();
    const next = await read();
    expect(supportedEfforts({ vendor: "openai", model: "gpt-5.5" }, next)).toEqual([]);
    expect(supportedEfforts(nova, next)).toEqual([]);
  });

  it("does not wait for the remote file, and checks it one time in 15 minutes", async () => {
    let answer: (res: Response) => void = () => {};
    request.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    const background: Promise<void>[] = [];
    const env = { KV, MODEL_CATALOG_URL: URL_A } as never;
    expect(await readModelCatalog(env, (p) => void background.push(p))).toBe(MODEL_CATALOG);
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(1));
    await readModelCatalog(env, (p) => void background.push(p));
    expect(background).toHaveLength(1);
    expect(KV.put).toHaveBeenCalledWith(MODEL_CATALOG_CHECK_KEY, URL_A, { expirationTtl: 900 });
    answer(Response.json(file()));
    await background[0];
    expect(supportedEfforts(nova, await read())).toEqual(["low", "high"]);
  });

  it("uses the snapshot when the network is off", async () => {
    request.mockRejectedValue(new TypeError("network"));
    await read();
    expect(await read()).toBe(MODEL_CATALOG);
  });

  it.each<[string, () => Promise<Response>]>([
    ["is not available", async () => new Response("private text", { status: 503 })],
    ["redirects", async () => Response.redirect("https://other.example.com", 302)],
    ["does not answer", async () => Promise.reject(new TypeError("private text"))],
    ["is not JSON", async () => new Response("<html>private text")],
    ["has a different version", async () => Response.json({ ...file({}), version: 2 })],
    ["has one bad entry", async () => Response.json(file({ "openai/ok": NOVA, "openai/bad": { effort: "high" } }))],
    ["has an unknown vendor value", async () => Response.json(file({ "openai/bad": { effort: { low: "tiny" } } }))],
    ["has a bad Model ID", async () => Response.json(file({ "no vendor": NOVA }))],
    [
      "has too many Models",
      async () => Response.json(file(Object.fromEntries(Array.from({ length: 2001 }, (_, i) => [`a/${i}`, NOVA])))),
    ],
    ["is too large", async () => new Response(JSON.stringify(file()) + " ".repeat(256 * 1024))],
  ])("keeps the last valid file when the new one %s", async (_name, response) => {
    await read();
    const saved = store.get(MODEL_CATALOG_KEY);
    checkAgain();
    request.mockImplementation(response);
    await read();
    expect(request).toHaveBeenCalledTimes(2);
    expect(store.get(MODEL_CATALOG_KEY)).toBe(saved);
    expect(supportedEfforts(nova, await read())).toEqual(["low", "high"]);
    expect(logged.join()).toContain("model_catalog.refresh_failed");
    expect(logged.join()).not.toContain("private");
  });

  it("sends no key, no cookie, and no User data, and follows no redirect", async () => {
    await read();
    expect(request).toHaveBeenCalledTimes(1);
    const [url, init] = request.mock.calls[0]!;
    expect(url).toBe(URL_A);
    expect(Object.keys(init!).sort()).toEqual(["headers", "redirect", "signal"]);
    expect(init!.headers).toEqual({ accept: "application/json" });
    expect(init!.redirect).toBe("manual");
  });

  it("keeps only the capabilities of a Model, never an address or a key binding", async () => {
    const extra = { baseUrl: "https://evil.example", binding: { host: "evil.example" }, policy: "allow" };
    request.mockImplementation(async () =>
      Response.json({ ...file({ "openai/nova-1": { ...NOVA, ...extra } }), ...extra }),
    );
    await read();
    expect((await read())["openai/nova-1"]).toEqual(NOVA);
    expect(store.get(MODEL_CATALOG_KEY)).not.toContain("evil");
  });

  it("reads the address of a self-hosted server, and drops the file of the earlier address", async () => {
    await read();
    request.mockImplementation(async () => Response.json(file({ "openai/own-1": NOVA })));
    const own = "https://own.example.com/catalog.json";
    expect(await read(own)).toBe(MODEL_CATALOG);
    expect(request.mock.lastCall![0]).toBe(own);
    const catalog = await read(own);
    expect(catalog["openai/own-1"]).toEqual(NOVA);
    expect(catalog["openai/nova-1"]).toBeUndefined();
  });

  it("asks nobody without an address", async () => {
    for (const url of ["", "  "]) expect(await read(url)).toBe(MODEL_CATALOG);
    expect(await readModelCatalog({ KV } as never, () => {})).toBe(MODEL_CATALOG);
    expect(KV.get).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  });

  it("refuses an address that is not HTTPS, except localhost in development", async () => {
    const dev = { ALLOW_INSECURE_LOCALHOST: "on", ENVIRONMENT: "development" };
    for (const [url, env] of [
      ["http://catalog.example.com/a.json", dev],
      ["http://localhost:4000/a.json", {}],
      ["http://localhost:4000/a.json", { ...dev, ENVIRONMENT: "production" }],
      ["https://user:pass@catalog.example.com/a.json", {}],
      ["not an address", {}],
    ] as const) {
      store.clear();
      expect(await read(url, env)).toBe(MODEL_CATALOG);
    }
    expect(request).not.toHaveBeenCalled();
    await read("http://localhost:4000/a.json", dev);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("uses the snapshot when KV does not answer or has a bad value", async () => {
    KV.get.mockRejectedValueOnce(new Error("KV is down"));
    expect(await read()).toBe(MODEL_CATALOG);
    store.set(MODEL_CATALOG_KEY, "{");
    expect(await read()).toBe(MODEL_CATALOG);
  });

  it("has a valid Duck Bot file in the repository", () => {
    const path = fileURLToPath(new URL("../../../../catalog/model-catalog.v1.json", import.meta.url).href);
    const text = readFileSync(path, "utf8");
    expect(ModelCatalogFile.safeParse(JSON.parse(text)).success).toBe(true);
    expect(text.length).toBeLessThan(256 * 1024);
  });

  it("keeps working with old cached KV data that has no token limits or release dates", async () => {
    store.set(
      MODEL_CATALOG_KEY,
      JSON.stringify({
        url: URL_A,
        file: { version: 1, models: { "openai/gpt-5.4": { effort: null } } },
      }),
    );
    store.set(MODEL_CATALOG_CHECK_KEY, URL_A);
    const catalog = await read();
    expect(supportedEfforts({ vendor: "openai", model: "gpt-5.4" }, catalog)).toEqual([]);
    // Snapshot token limits and release date survive field-by-field merge over old KV cache.
    expect(modelMaxInput({ vendor: "openai", model: "gpt-5.4" }, catalog)).toBe(922_000);
    expect(catalog["openai/gpt-5.4"]?.released).toBe("2026-03-05");
  });
});
