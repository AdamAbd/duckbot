import { describe, expect, it, vi } from "vite-plus/test";
import { createBearerAuth } from "./bearer-auth";
import type { TokenStore } from "./types";

function fakeStore(initial: string | null): TokenStore & { calls: string[] } {
  let token = initial;
  const calls: string[] = [];
  return {
    calls,
    getToken: vi.fn(async () => {
      calls.push("get");
      return token;
    }),
    setToken: vi.fn(async (t: string) => {
      calls.push("set");
      token = t;
    }),
    clearToken: vi.fn(async () => {
      calls.push("clear");
      token = null;
    }),
  };
}

describe("bearer auth over the Keychain store", () => {
  it("reads the store once and caches the token", async () => {
    const store = fakeStore("t1");
    const auth = createBearerAuth(store);
    expect(await auth.getToken()).toBe("t1");
    expect(await auth.getToken()).toBe("t1");
    expect(store.calls).toEqual(["get"]);
  });

  it("stores a new token and clears on sign-out", async () => {
    const store = fakeStore(null);
    const auth = createBearerAuth(store);
    await auth.onToken("t2");
    expect(await auth.getToken()).toBe("t2");
    await auth.onToken(null);
    expect(await auth.getToken()).toBeNull();
    expect(store.calls).toEqual(["set", "clear"]);
  });
});
