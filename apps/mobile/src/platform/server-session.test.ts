import { expect, it, vi } from "vite-plus/test";
import { API_URL, createUiStorage } from "./config";
import { loadServer } from "./server-session";

const items = vi.hoisted(() => new Map<string, string>());
vi.mock("expo-secure-store", () => ({
  getItem: (key: string) => items.get(key) ?? null,
  setItem: (key: string, value: string) => items.set(key, value),
  getItemAsync: async (key: string) => items.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => {
    items.set(key, value);
  },
  deleteItemAsync: async (key: string) => {
    items.delete(key);
  },
}));

it.each([true, false])("upgrades in place and isolates the next server when removal succeeds = %s", async (online) => {
  items.clear();
  items.set("duckbot.bearer", "first");
  items.set("ui.duckbot.outbox", "waiting");
  const a = loadServer();
  expect(a.origin).toBe(API_URL);
  expect(await a.tokens.getToken()).toBe("first");
  expect(createUiStorage(a.scope).get("duckbot.outbox")).toBe("waiting");
  const seen: (string | null)[] = [];
  const b = await a.change("https://b.test", async () => {
    seen.push(await a.tokens.getToken());
    if (!online) throw new Error("offline");
  });
  expect(seen).toEqual(["first"]);
  expect(items.has("duckbot.bearer")).toBe(false);
  await a.tokens.setToken("late");
  expect(await b.tokens.getToken()).toBeNull();
  expect(createUiStorage(b.scope).get("duckbot.outbox")).toBeNull();
  await b.tokens.setToken("second");
  const restarted = loadServer();
  expect(restarted.origin).toBe("https://b.test");
  expect(await restarted.tokens.getToken()).toBe("second");
});

it("bounds removal time and starts another empty session on return", async () => {
  vi.useFakeTimers();
  try {
    items.clear();
    const first = loadServer();
    await first.tokens.setToken("first");
    const change = first.change("https://own.test", () => new Promise(() => {}));
    await vi.advanceTimersByTimeAsync(10000);
    const own = await change;
    await own.tokens.setToken("own");
    const back = await own.change(API_URL, async () => {});
    expect(await back.tokens.getToken()).toBeNull();
    expect(first.active()).toBe(false);
    expect(own.active()).toBe(false);
  } finally {
    vi.useRealTimers();
  }
});

it.each([
  "",
  "{",
  "null",
  '{"origin":"http://other.test","generation":1}',
  '{"origin":"https://other.test","generation":0,"since":0}',
])("recovers from a damaged selection in a fresh scope (%#)", async (saved) => {
  items.clear();
  items.set("duckbot.bearer", "legacy");
  items.set("server.1.duckbot.bearer", "old");
  items.set("duckbot.server", saved);
  const first = loadServer();
  expect(first.origin).toBe(API_URL);
  expect(await first.tokens.getToken()).toBeNull();
  expect(loadServer().scope).toBe(first.scope);
  await first.tokens.setToken("previous");
  createUiStorage(first.scope).set("duckbot.outbox", "waiting");
  items.set("duckbot.server", saved);
  const second = loadServer();
  expect(second.scope).not.toBe(first.scope);
  expect(await second.tokens.getToken()).toBeNull();
  expect(createUiStorage(second.scope).get("duckbot.outbox")).toBeNull();
});

it("opens signed out even when the Keystore cannot read or save the selection", async () => {
  items.clear();
  items.set("duckbot.bearer", "legacy");
  const fail = () => {
    throw new Error("Keystore unavailable");
  };
  const read = vi.spyOn(items, "get").mockImplementationOnce(fail);
  const write = vi.spyOn(items, "set").mockImplementationOnce(fail);
  try {
    const restored = loadServer();
    expect(restored.origin).toBe(API_URL);
    expect(restored.scope).not.toBe("");
    expect(await restored.tokens.getToken()).toBeNull();
  } finally {
    read.mockRestore();
    write.mockRestore();
  }
});

it("leaves an implicit default unsaved and follows the build default after an explicit return", async () => {
  items.clear();
  const original = loadServer();
  expect(items.has("duckbot.server")).toBe(false);
  const own = await original.change("https://own.test", async () => {});
  const back = await own.change(API_URL, async () => {});
  expect(JSON.parse(items.get("duckbot.server")!).origin).toBe("default");
  vi.stubEnv("EXPO_PUBLIC_API_URL", "https://new.test");
  vi.resetModules();
  try {
    const updated = (await import("./server-session")).loadServer();
    expect(updated.origin).toBe("https://new.test");
    expect(updated.scope).toBe(back.scope);
  } finally {
    vi.unstubAllEnvs();
    vi.resetModules();
  }
});
