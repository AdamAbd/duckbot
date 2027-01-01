import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

const secureStore = vi.hoisted(() => {
  const backing = new Map<string, string>();
  return {
    backing,
    getItem: vi.fn((key: string) => backing.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => {
      backing.set(key, value);
    }),
    deleteItemAsync: vi.fn(async (key: string) => {
      backing.delete(key);
    }),
  };
});

vi.mock("expo-secure-store", () => ({
  getItem: secureStore.getItem,
  setItem: secureStore.setItem,
  deleteItemAsync: secureStore.deleteItemAsync,
}));

import { createUiStorage, resolveSocialProviders } from "./config";

describe("createUiStorage", () => {
  beforeEach(() => {
    secureStore.backing.clear();
    secureStore.getItem.mockClear();
    secureStore.setItem.mockClear();
    secureStore.deleteItemAsync.mockClear();
  });

  it("keeps duckbot.draft.* keys in memory without touching SecureStore", () => {
    const storage = createUiStorage();
    const key = "duckbot.draft.bot.chief-of-staff";
    const bigDraft = "a".repeat(4096);

    expect(storage.get(key)).toBeNull();
    storage.set(key, bigDraft);
    expect(storage.get(key)).toBe(bigDraft);

    expect(secureStore.getItem).not.toHaveBeenCalled();
    expect(secureStore.setItem).not.toHaveBeenCalled();
    expect(secureStore.deleteItemAsync).not.toHaveBeenCalled();

    storage.set(key, "");
    expect(storage.get(key)).toBeNull();
    expect(secureStore.setItem).not.toHaveBeenCalled();
    expect(secureStore.deleteItemAsync).not.toHaveBeenCalled();
  });

  it("lists the drafts in memory, so sign-out can delete them", () => {
    const storage = createUiStorage();
    storage.set("duckbot.theme", "dark");
    storage.set("duckbot.draft.user.u_1.bot.chief", "Draft");
    expect(storage.keys()).toEqual(["duckbot.draft.user.u_1.bot.chief"]);
    for (const key of storage.keys()) storage.set(key, "");
    expect(storage.keys()).toEqual([]);
    expect(storage.get("duckbot.draft.user.u_1.bot.chief")).toBeNull();
    expect(storage.get("duckbot.theme")).toBe("dark");
  });

  it("persists non-draft keys to SecureStore and deletes them on empty set or clear", async () => {
    const storage = createUiStorage();
    const key = "duckbot.theme";

    storage.set(key, "dark");
    expect(storage.get(key)).toBe("dark");
    expect(secureStore.setItem).toHaveBeenCalledWith("ui.duckbot.theme", "dark");

    // A fresh instance hydrates from SecureStore.
    const fresh = createUiStorage();
    expect(fresh.get(key)).toBe("dark");
    expect(secureStore.getItem).toHaveBeenCalledWith("ui.duckbot.theme");

    // Setting "" deletes instead of writing an empty string.
    secureStore.setItem.mockClear();
    fresh.set(key, "");
    await Promise.resolve();
    expect(fresh.get(key)).toBeNull();
    expect(secureStore.setItem).not.toHaveBeenCalled();
    expect(secureStore.deleteItemAsync).toHaveBeenCalledWith("ui.duckbot.theme");

    // Explicit clear() also deletes.
    fresh.set(key, "light");
    secureStore.deleteItemAsync.mockClear();
    fresh.clear(key);
    await Promise.resolve();
    expect(fresh.get(key)).toBeNull();
    expect(secureStore.deleteItemAsync).toHaveBeenCalledWith("ui.duckbot.theme");
  });
});

describe("resolveSocialProviders", () => {
  it("uses build-time providers when configured", () => {
    expect(resolveSocialProviders(["google"], ["github"], false)).toEqual(["google"]);
  });

  it("falls back to discovered providers when build-time list is empty", () => {
    expect(resolveSocialProviders([], ["google", "github"], false)).toEqual(["google", "github"]);
  });

  it("includes github when FAKE_OAUTH is enabled even if server returns []", () => {
    expect(resolveSocialProviders([], [], true)).toEqual(["github"]);
    expect(resolveSocialProviders([], undefined, true)).toEqual(["github"]);
    expect(resolveSocialProviders(["google"], undefined, true)).toEqual(["google", "github"]);
  });

  it("does not duplicate github when already present", () => {
    expect(resolveSocialProviders([], ["github"], true)).toEqual(["github"]);
  });
});

it.each([
  [undefined, "https://duckbot.adamabd.id"],
  ["http://localhost:3000/", "http://localhost:3000"],
])("selects the mobile API origin with EXPO_PUBLIC_API_URL set to %s", async (override, expected) => {
  vi.stubEnv("EXPO_PUBLIC_API_URL", override);
  vi.resetModules();
  try {
    expect((await import("./config")).API_URL).toBe(expected);
  } finally {
    vi.unstubAllEnvs();
    vi.resetModules();
  }
});
