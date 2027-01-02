import { it, expect } from "vite-plus/test";
import { ResendConnection, type StoredEmail } from "./connection";
import type { SealedSecret } from "../../permissions/vault-crypto";

it("keeps verification on the server, stops after verification and refuses a second owner", async () => {
  const owners = new Map<string, string>();
  const checks: number[] = [];
  let verified = false;
  let calls = 0;
  function account(user: string) {
    let saved: StoredEmail | undefined;
    return new ResendConnection({
      read: async () => saved,
      write: async (state) => {
        saved = state;
      },
      clear: async () => {
        saved = undefined;
      },
      seal: async () => ({}) as SealedSecret,
      open: async () => "re_private",
      schedule: async (seconds) => {
        checks.push(seconds);
      },
      claim: async (domain) => {
        if (domain && owners.has(domain) && owners.get(domain) !== user) return false;
        if (domain) owners.set(domain, user);
        return true;
      },
      transport: (async (url) => {
        calls++;
        if ((url instanceof Request ? url.url : String(url)).includes("?"))
          return Response.json({ data: [{ id: "abc", name: "mail.example.com" }] });
        if ((url instanceof Request ? url.url : String(url)).endsWith("verify")) return Response.json({ id: "abc" });
        return Response.json({
          id: "abc",
          name: "mail.example.com",
          status: verified ? "verified" : "pending",
          records: [],
        });
      }) as typeof fetch,
    });
  }
  const alice = account("alice"),
    bob = account("bob");
  const input = { action: "connect", key: "re_private", domain: "mail.example.com" } as const;
  await alice.change(input);
  expect(await bob.view()).toBeUndefined();
  expect((await alice.view())?.inUse).toBe(false);
  // `Stop` before the first verification removes the setup and its key.
  await alice.change({ action: "disconnect" });
  expect(await alice.view()).toBeUndefined();
  await alice.tick("abc", 0);
  expect(await alice.view()).toBeUndefined();
  checks.length = 0;
  await alice.change(input);
  expect(JSON.stringify(await alice.view())).not.toContain("re_private");
  await alice.tick("abc", 0);
  expect(checks).toEqual([30, 60]);
  verified = true;
  await alice.tick("abc", 1);
  expect(await alice.view()).toMatchObject({ status: "verified", inUse: true });
  const before = calls;
  await alice.tick("abc", 2);
  expect(calls).toBe(before);
  await expect(bob.change(input)).rejects.toThrow("already connected");
  expect(await bob.view()).toBeUndefined();
  const mail = {
    from: { email: "bot@mail.example.com", name: "Bot" },
    to: "friend@example.org",
    subject: "Report",
    text: "Hello",
    headers: {},
  };
  await expect(bob.send(mail, "call-1")).rejects.toThrow();
  await bob.change({ action: "disconnect" });
  expect((await alice.view())?.status).toBe("verified");
  await alice.change({ action: "disconnect" });
  expect(await alice.view()).toMatchObject({ status: "disconnected", inUse: true });
  const removed = calls;
  await alice.tick("abc", 0);
  expect(calls).toBe(removed);
});

it("ends automatic checks after twelve attempts even when DNS never changes", async () => {
  let stored: StoredEmail | undefined;
  const delays: number[] = [];
  const service = new ResendConnection({
    read: async () => structuredClone(stored),
    write: async (value) => {
      stored = value;
    },
    clear: async () => {
      stored = undefined;
    },
    seal: async () => ({}) as SealedSecret,
    open: async () => "re_private",
    claim: async () => true,
    schedule: async (seconds) => {
      delays.push(seconds);
    },
    transport: (async (url) =>
      Response.json(
        (url instanceof Request ? url.url : String(url)).includes("?")
          ? { data: [], has_more: false }
          : { id: "dns", name: "mail.example.com", status: "pending", records: [] },
      )) as typeof fetch,
  });
  await service.change({ action: "connect", domain: "mail.example.com", key: "re_private" });
  await service.change({ action: "check" });
  for (let i = 0; i < 15; i++) await service.tick("dns", i);
  expect(delays).toEqual([30, 60, 120, 240, 480, 960, 1800, 3600, 7200, 14400, 28800, 43200]);
  expect((await service.view())?.status).toBe("failed");
});

it("never saves a sending-only key or leaks a reflected key", async () => {
  let writes = 0;
  let seals = 0;
  let reflected = false;
  const service = new ResendConnection({
    read: async () => undefined,
    write: async () => {
      writes++;
    },
    clear: async () => {},
    seal: async () => {
      seals++;
      return {} as SealedSecret;
    },
    open: async () => {
      throw new Error("No key");
    },
    claim: async () => true,
    schedule: async () => {},
    transport: (async () =>
      reflected
        ? Response.json({ data: [], message: "re_example_only" })
        : Response.json({ name: "restricted_api_key", message: "re_example_only" }, { status: 401 })) as typeof fetch,
  });
  const connect = () => service.change({ action: "connect", key: "re_example_only", domain: "mail.example.com" });
  await expect(connect()).rejects.toThrow(/^This key can only send. Make a key with Full access\.$/);
  reflected = true;
  await expect(connect()).rejects.toThrow(/^Could not connect to Resend. Try again\.$/);
  expect(seals).toBe(0);
  expect(writes).toBe(0);
});

it("upgrades a sending connection and deletes only the registered hook", async () => {
  let state: StoredEmail = {
    id: "domain",
    sealed: {} as SealedSecret,
    attempt: 0,
    view: { domain: "mail.example.org", status: "verified", records: [], inUse: true },
  };
  const calls: string[] = [];
  const service = new ResendConnection({
    origin: "https://app.example.org",
    read: async () => state,
    write: async (next) => {
      state = next;
    },
    clear: async () => {},
    claim: async () => true,
    seal: async () => ({}) as SealedSecret,
    open: async () => "re_private",
    schedule: async () => {},
    transport: (async (url, init) => {
      const path = new URL(url instanceof Request ? url.url : String(url)).pathname;
      calls.push(init?.method + " " + path);
      if (path === "/webhooks") return Response.json({ id: "mine", signing_secret: "whsec_YWJj" });
      return Response.json({
        id: "domain",
        name: "mail.example.org",
        status: "pending",
        records: [
          { record: "DKIM", name: "a", type: "TXT", value: "x", ttl: "Auto", status: "verified" },
          { record: "SPF", name: "b", type: "MX", value: "y", ttl: "Auto", status: "verified" },
          { record: "Receiving", name: "mail", type: "MX", value: "z", ttl: "Auto", status: "pending" },
        ],
      });
    }) as typeof fetch,
  });
  await service.upgrade();
  await service.upgrade();
  expect(await service.view()).toMatchObject({ status: "verified", receiving: false });
  expect(JSON.stringify(state)).not.toContain("whsec_");
  await service.change({ action: "disconnect" });
  expect(calls).toContain("PATCH /domains/domain");
  expect(calls.filter((c) => c.includes("/webhooks"))).toEqual(["POST /webhooks", "DELETE /webhooks/mine"]);
});

it("keeps sending when Resend refuses the webhook", async () => {
  let state: StoredEmail | undefined;
  let refuse = true;
  const service = new ResendConnection({
    origin: "https://app.example.org",
    read: async () => structuredClone(state),
    write: async (next) => {
      state = next;
    },
    clear: async () => {},
    claim: async () => true,
    seal: async () => ({}) as SealedSecret,
    open: async () => "re_private",
    schedule: async () => {},
    transport: (async (url, init) => {
      const { pathname, search } = new URL(url instanceof Request ? url.url : String(url));
      if (pathname === "/webhooks")
        return refuse
          ? Response.json({ name: "validation_error" }, { status: 403 })
          : Response.json({ id: "mine", signing_secret: "whsec_YWJj" });
      if (search) return Response.json({ data: [], has_more: false });
      if (init?.method === "PATCH") return Response.json({ id: "domain" });
      const record = { type: "TXT", value: "x", ttl: "Auto", status: "verified" };
      return Response.json({
        id: "domain",
        name: "mail.example.org",
        status: "verified",
        records: [
          { ...record, record: "DKIM", name: "a" },
          { ...record, record: "SPF", name: "b" },
          { ...record, record: "Receiving", name: "mail", type: "MX" },
        ],
      });
    }) as typeof fetch,
  });
  await service.change({ action: "connect", domain: "mail.example.org", key: "re_private" });
  for (let i = 0; i < 2; i++) {
    const view = await service.upgrade();
    expect(view).toMatchObject({ status: "verified", inUse: true });
    expect(view?.receiving).toBeFalsy();
  }
  await expect(service.change({ action: "check" })).rejects.toThrow("Your plan can have a limit");
  expect((await service.view())?.status).toBe("verified");
  refuse = false;
  await service.change({ action: "check" });
  expect(await service.view()).toMatchObject({ status: "verified", receiving: true });
});

it("backs up the Resend key and signing Secret as Vault envelopes", async () => {
  const { fakeDoStorage } = await import("../../testing/do-sqlite");
  const { backupPage, pause } = await import("../../account/backup");
  const { importMasterKey, DEV_VAULT_MASTER_KEY, openSecret, sealSecret, secretAad } =
    await import("../../permissions/vault-crypto");
  const { fakeResend } = await import("./fake-resend");
  const storage = fakeDoStorage();
  const master = await importMasterKey(DEV_VAULT_MASTER_KEY);
  const aad = (id: string) => secretAad("alice", id, "resend");
  const service = new ResendConnection({
    origin: "https://app.example.org",
    read: async () => storage.kv.get<StoredEmail>("email:resend"),
    write: async (state) => storage.kv.put("email:resend", state),
    clear: async () => {},
    claim: async () => true,
    schedule: async () => {},
    seal: (value, id) => sealSecret(master, JSON.stringify(value), aad(id)),
    open: async (value, id) => JSON.parse(await openSecret(master, value, aad(id))) as string,
    transport: fakeResend(),
  });
  await service.change({ action: "connect", domain: "mail.example.com", key: "re_verified" });
  pause(storage as never, { id: "backup", until: Date.now() + 90000 }, null);
  const page = await backupPage(storage as never, "backup");
  expect(JSON.stringify(page)).not.toMatch(/whsec_|re_verified/);
  const record = page.tables.find((t) => t.name === "@kv")?.rows.find((r) => r["key"] === "email:resend")?.[
    "value"
  ] as StoredEmail;
  expect(await openSecret(master, record.sealed!, aad(record.id))).toBe(JSON.stringify("re_verified"));
  expect(await openSecret(master, record.hook!.secret, aad(record.hook!.token))).toBe(
    JSON.stringify("whsec_ZXhhbXBsZQ=="),
  );
});
