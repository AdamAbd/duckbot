import { describe, expect, it, vi } from "vite-plus/test";
import { createBearerAuth } from "./bearer-auth";

function fakeStore(initial: string | null) {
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

  it("retries a denied read and shares the successful read across callers", async () => {
    const store = fakeStore("saved");
    store.getToken.mockRejectedValueOnce(new Error("denied"));
    const auth = createBearerAuth(store);
    await expect(auth.getToken()).rejects.toThrow("denied");
    expect(await Promise.all([auth.getToken(), auth.getToken()])).toEqual(["saved", "saved"]);
    expect(store.getToken).toHaveBeenCalledTimes(2);
  });

  it("reads the Keychain again after a failed write or removal", async () => {
    const store = fakeStore(null);
    const auth = createBearerAuth(store);
    expect(await auth.getToken()).toBeNull();
    store.setToken.mockRejectedValueOnce(new Error("denied"));
    await expect(auth.onToken("unsaved")).rejects.toThrow("denied");
    expect(await auth.getToken()).toBeNull();
    await auth.onToken("saved");
    store.clearToken.mockRejectedValueOnce(new Error("denied"));
    await expect(auth.onToken(null)).rejects.toThrow("denied");
    expect(await auth.getToken()).toBe("saved");
    expect(store.getToken).toHaveBeenCalledTimes(3);
  });

  it("keeps reads and sign-out in order while a sign-in write is pending", async () => {
    const store = fakeStore(null);
    let finish!: () => void;
    const gate = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const auth = createBearerAuth({
      ...store,
      async setToken(token) {
        await gate;
        await store.setToken(token);
      },
    });
    const signIn = auth.onToken("saved");
    const read = auth.getToken();
    const signOut = auth.onToken(null);
    await Promise.resolve();
    expect(store.clearToken).not.toHaveBeenCalled();
    finish();
    await signIn;
    expect(await read).toBe("saved");
    await signOut;
    expect(await auth.getToken()).toBeNull();
    expect(await store.getToken()).toBeNull();
    expect(store.calls).toEqual(["set", "clear", "get"]);
  });
});
