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
