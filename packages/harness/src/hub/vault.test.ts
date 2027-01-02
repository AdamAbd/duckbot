import type { DatabaseSync } from "node:sqlite";
import { COMPOSIO_KEY_NAME, MAX_MODEL_FAVORITES, MODEL_KEY_BINDINGS, type ModelVendor } from "@duckbot/domain";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { reviewUpload } from "../skills/upload";
import type { HarnessEnv } from "../env";
import { DEV_VAULT_MASTER_KEY } from "../permissions/vault-crypto";
import { fakeDoStorage, tableNames } from "../testing/do-sqlite";
import { createFakeServices } from "../testing/fake-services";

/** The real `UserHub` on fake storage, with the fake Infisical. */

vi.mock("../rpc", () => ({
  agentStub: async () => ({}),
}));
vi.mock("agents", () => ({
  Agent: class {
    constructor(
      readonly ctx: unknown,
      readonly env: unknown,
    ) {}
  },
}));
const { UserHub } = await import("./user-hub");

const CLIENT_SECRET = "fake-client-secret-123";
const URL_OK = "https://api.example.com/v1";
const binding = { host: "api.example.com", header: "authorization", scheme: "Bearer " };
const connection = {
  siteUrl: "https://infisical.example",
  clientId: "fake-client-id",
  clientSecret: CLIENT_SECRET,
  projectId: "project-a",
};
const token = (value: string, backend: "built-in" | "infisical" = "infisical") => ({
  name: "ACME_TOKEN",
  kind: "tool",
  vendor: null,
  binding,
  value,
  backend,
});

const fake = { ...createFakeServices() };
const logged: string[] = [];
beforeEach(() => {
  Object.assign(fake, createFakeServices());
  vi.stubGlobal("fetch", (input: RequestInfo, init?: RequestInit) => fake.fetch(input, init));
  logged.length = 0;
  for (const method of ["log", "info", "warn", "error"] as const) {
    vi.spyOn(console, method).mockImplementation((...args) => void logged.push(JSON.stringify(args)));
  }
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function start(storage = fakeDoStorage(), more: Partial<HarnessEnv> = {}) {
  const env = { ENVIRONMENT: "test", VAULT_MASTER_KEY: DEV_VAULT_MASTER_KEY, ...more } as unknown as HarnessEnv;
  const hub = new UserHub({ storage, waitUntil: () => undefined } as never, env as never);
  Object.assign(hub, { name: "user_1" });
  hub.onStart();
  return { hub, db: storage.db, storage };
}
const dump = (db: DatabaseSync) =>
  JSON.stringify(tableNames(db).map((t) => [t, db.prepare(`SELECT * FROM "${t}"`).all()]));
const names = () => [...fake.state.infisicalSecrets.keys()];

it("records only the date of the last use, in the time zone of the User", async () => {
  vi.useFakeTimers({ now: new Date("2026-12-28T20:00:00Z"), toFake: ["Date"] });
  const { hub, db } = start();
  await hub.setTimezone("Asia/Jakarta");
  await hub.saveSecret(token("value-one-0001", "built-in"));
  expect((await hub.listSecrets())[0]).toMatchObject({ lastUsedOn: null, available: true });

  // A refused host and the redaction list are not a use.
  await expect(hub.resolveSecretValue("ACME_TOKEN", "https://evil.example")).rejects.toThrow("binding");
  await hub.secretValuesForRedaction();
  expect((await hub.listSecrets())[0]!.lastUsedOn).toBeNull();

  await hub.resolveSecretValue("ACME_TOKEN", URL_OK);
  expect((await hub.listSecrets())[0]!.lastUsedOn).toBe("2026-12-29");

  // The second use on the same day writes nothing.
  db.exec("CREATE TRIGGER once BEFORE UPDATE ON secrets BEGIN SELECT RAISE(ABORT, 'second write'); END");
  await hub.resolveSecretValue("ACME_TOKEN", URL_OK);
  expect(logged.join()).not.toContain("vault.last_use_failed");
  db.exec("DROP TRIGGER once");

  // A new value and a new place keep the date.
  await hub.saveSecret(token("value-two-0002", "built-in"));
  await hub.connectInfisical(connection);
  const [moved] = [await hub.saveSecret(token("value-two-0002"))];
  expect(moved).toMatchObject({ backend: "infisical", lastUsedOn: "2026-12-29" });
  vi.setSystemTime(new Date("2026-12-30T01:00:00Z"));
  await hub.resolveSecretValue("ACME_TOKEN", URL_OK);
  expect((await hub.listSecrets())[0]!.lastUsedOn).toBe("2026-12-30");
});

it("records a use inside the hub too, for example the Composio key", async () => {
  const { hub } = start();
  await hub.saveSecret({ ...token("ck-fake-0001", "built-in"), name: COMPOSIO_KEY_NAME, kind: "composio-key" });
  await hub.refreshApps().catch(() => undefined);
  expect((await hub.listSecrets())[0]!.lastUsedOn).toMatch(/^\d{4}-\d\d-\d\d$/);
});

it("gives the value also when it cannot save the date", async () => {
  const { hub, db } = start();
  await hub.saveSecret(token("value-one-0001", "built-in"));
  db.exec("CREATE TRIGGER broken BEFORE UPDATE ON secrets BEGIN SELECT RAISE(ABORT, 'broken'); END");
  expect(await hub.resolveSecretValue("ACME_TOKEN", URL_OK)).toBe("value-one-0001");
  expect(logged.join()).toContain("vault.last_use_failed");
});

it.each([
  ["refuse", "Infisical refused"],
  ["down", "did not answer"],
] as const)(
  "keeps the Secret when Infisical does not delete it (%s), and deletes it on a retry",
  async (mode, reason) => {
    const { hub } = start();
    await hub.connectInfisical(connection);
    const { id } = await hub.saveSecret(token("value-one-0001"));
    fake.state.infisicalMode = mode;
    await expect(hub.deleteSecret(id)).rejects.toThrow(reason);
    expect(await hub.listSecrets()).toMatchObject([{ id, available: true }]);
    expect(names()).toHaveLength(1);

    fake.state.infisicalMode = "ok";
    // The first request can arrive although its answer did not. Then the value is gone already.
    if (mode === "down") fake.state.infisicalSecrets.clear();
    expect(await hub.deleteSecret(id)).toBe(true);
    expect(await hub.listSecrets()).toEqual([]);
    expect(names()).toEqual([]);
  },
);

it("disconnects while Infisical does not answer, keeps the rows, and deletes the sign-in data", async () => {
  const { hub, db, storage } = start();
  await hub.connectInfisical(connection);
  await hub.saveSecret(token("value-one-0001"));
  fake.state.infisicalMode = "down";
  expect(await hub.disconnectInfisical()).toEqual({ defaultBackend: "built-in", infisical: null });
  expect(await hub.listSecrets()).toMatchObject([{ name: "ACME_TOKEN", available: false }]);
  await expect(hub.resolveSecretValue("ACME_TOKEN", URL_OK)).rejects.toThrow();
  const stored = dump(db);
  for (const gone of [CLIENT_SECRET, "INFISICAL_CLIENT_SECRET", connection.clientId])
    expect(stored).not.toContain(gone);
  expect(names()).toHaveLength(1);

  fake.state.infisicalMode = "ok";
  // The same place in another form, after a restart.
  const again = start(storage).hub;
  await again.connectInfisical({ ...connection, siteUrl: "https://INFISICAL.example/" });
  expect(await again.listSecrets()).toMatchObject([{ available: true }]);
  expect(await again.resolveSecretValue("ACME_TOKEN", URL_OK)).toBe("value-one-0001");
});

it.each([
  ["project", { projectId: "project-b" }],
  ["environment", { environment: "dev" }],
  ["folder", { secretPath: "/other" }],
])("never gives the value of the same name in a different %s", async (_what, other) => {
  const { hub } = start();
  await hub.connectInfisical(connection);
  const { id } = await hub.saveSecret(token("value-one-0001"));
  await hub.disconnectInfisical();
  const at = { projectId: "project-a", environment: "prod", secretPath: "/duckbot", ...other };
  const foreign = `${at.projectId}/${at.environment}${at.secretPath}/ACME_TOKEN`;
  fake.state.infisicalSecrets.set(foreign, "value-of-another-secret");

  await hub.connectInfisical({ ...connection, ...other });
  expect(await hub.listSecrets()).toMatchObject([{ id, available: false }]);
  await expect(hub.resolveSecretValue("ACME_TOKEN", URL_OK)).rejects.toThrow();
  expect(await hub.secretValuesForRedaction()).not.toContain("value-of-another-secret");

  // Delete must not reach the other Secret. Remove changes only the list.
  await expect(hub.deleteSecret(id)).rejects.toThrow("[conflict]");
  expect(await hub.listSecrets()).toHaveLength(1);
  expect(await hub.deleteSecret(id, true)).toBe(true);
  expect(await hub.listSecrets()).toEqual([]);
  expect(names()).toHaveLength(2);
});

it("does not count a Model key as present while it is not available, and keeps the setup of the User", async () => {
  const { hub } = start();
  await hub.connectInfisical(connection);
  const vendor: ModelVendor = "anthropic";
  await hub.saveSecret({
    ...token("sk-ant-fake-0001"),
    name: "ANTHROPIC_API_KEY",
    kind: "model-key",
    vendor,
    binding: MODEL_KEY_BINDINGS[vendor],
  });
  await hub.setModelSlots({
    main: { model: { vendor, model: "claude-opus-5-5" } },
    background: null,
    backup: null,
  });
  await hub.disconnectInfisical();
  expect(await hub.hasModelKey(vendor)).toBe(false);
  expect(await hub.listVendors()).toMatchObject([{ vendor, hasKey: false }]);
  await expect(hub.resolveModelKey(vendor, "https://api.anthropic.com")).rejects.toThrow("No Model BYOK Key");
  // The User does not go back to the first run.
  expect(await hub.onboardingState()).toEqual({ hasModelKey: true });
});

it("keeps the provider when Infisical does not delete its key", async () => {
  const { hub } = start();
  await hub.connectInfisical(connection);
  const key = { ...token("sk-fake-openai-0001"), name: "OPENAI_API_KEY", kind: "model-key", vendor: "openai" };
  await hub.saveSecret({ ...key, binding: MODEL_KEY_BINDINGS.openai });
  fake.state.infisicalMode = "refuse";
  await expect(hub.removeVendor("openai")).rejects.toThrow("Infisical refused");
  expect(await hub.listVendors()).toMatchObject([{ vendor: "openai", hasKey: true }]);
});

it("gives the current place to rows from before this version", async () => {
  const { hub, db, storage } = start();
  await hub.connectInfisical(connection);
  await hub.saveSecret(token("value-one-0001"));
  db.exec("UPDATE external_secrets SET source = NULL");
  const next = start(storage).hub;
  expect(await next.listSecrets()).toMatchObject([{ available: true }]);
  await next.disconnectInfisical();
  await next.connectInfisical({ ...connection, projectId: "project-b" });
  expect(await next.listSecrets()).toMatchObject([{ available: false }]);
});

it("does not overwrite a different Secret with the same name in another project", async () => {
  const { hub } = start();
  await hub.connectInfisical(connection);
  await hub.saveSecret(token("value-one-0001"));
  await hub.disconnectInfisical();
  await hub.connectInfisical({ ...connection, projectId: "project-b" });
  const foreign = "project-b/prod/duckbot/ACME_TOKEN";
  fake.state.infisicalSecrets.set(foreign, "value-of-another-secret");
  await expect(hub.saveSecret(token("value-two-0002"))).rejects.toThrow("[conflict] This Infisical project has");
  expect(fake.state.infisicalSecrets.get(foreign)).toBe("value-of-another-secret");
  expect(await hub.listSecrets()).toMatchObject([{ available: false }]);

  // No Secret with this name there: the new value goes to the connected project.
  fake.state.infisicalSecrets.delete(foreign);
  expect(await hub.saveSecret(token("value-two-0002"))).toMatchObject({ available: true });
});

/** Infisical handles the next DELETE, but its answer waits for `answer()`. */
function slowDelete() {
  let answer = () => {};
  let arrived = () => {};
  const gate = new Promise<void>((resolve) => (answer = resolve));
  const sent = new Promise<void>((resolve) => (arrived = resolve));
  vi.stubGlobal("fetch", async (input: RequestInfo, init?: RequestInit) => {
    const res = await fake.fetch(input, init);
    if (init?.method === "DELETE") {
      arrived();
      await gate;
    }
    return res;
  });
  return { sent, answer };
}

it("keeps a new value that the User saves while a delete waits for Infisical", async () => {
  const { hub } = start();
  await hub.connectInfisical(connection);
  const { id } = await hub.saveSecret(token("value-one-0001"));
  const slow = slowDelete();
  const deleted = hub.deleteSecret(id);
  await slow.sent;
  const saved = hub.saveSecret(token("value-two-0002"));
  // Time for the save to go first, if nothing holds it.
  await new Promise((r) => setTimeout(r, 20));
  slow.answer();
  await Promise.all([deleted, saved]);
  expect(await hub.listSecrets()).toMatchObject([{ name: "ACME_TOKEN", available: true }]);
  expect(await hub.resolveSecretValue("ACME_TOKEN", URL_OK)).toBe("value-two-0002");
});

it("keeps a provider that a Model Slot starts to use while Infisical deletes its key", async () => {
  const { hub } = start();
  await hub.connectInfisical(connection);
  const key = { ...token("sk-fake-openai-0001"), name: "OPENAI_API_KEY", kind: "model-key", vendor: "openai" };
  await hub.saveSecret({ ...key, binding: MODEL_KEY_BINDINGS.openai });
  const slow = slowDelete();
  const removed = hub.removeVendor("openai");
  await slow.sent;
  await hub.setModelSlots({ main: { model: { vendor: "openai", model: "gpt-5" } }, background: null, backup: null });
  slow.answer();
  await expect(removed).rejects.toThrow("A Model Slot uses this vendor");
  expect(await hub.listVendors()).toMatchObject([{ vendor: "openai", hasKey: false }]);
});

it("leaves no value in the list, the errors, the logs, or plain storage", async () => {
  const { hub, db } = start();
  await hub.connectInfisical(connection);
  const { id } = await hub.saveSecret(token("value-one-0001"));
  await hub.saveSecret({ ...token("value-two-0002", "built-in"), name: "OTHER_TOKEN" });
  await hub.resolveSecretValue("ACME_TOKEN", URL_OK);
  fake.state.infisicalMode = "refuse";
  const error = String(await hub.deleteSecret(id).catch((e: unknown) => e));
  await hub.disconnectInfisical();
  const places = [JSON.stringify(await hub.listSecrets()), error, logged.join(), dump(db)];
  for (const place of places)
    for (const value of ["value-one-0001", "value-two-0002", CLIENT_SECRET]) expect(place).not.toContain(value);
});

it("refuses to save a Skill review with a Secret in a script or an incomplete Vault check", async () => {
  const { hub } = start();
  await hub.connectInfisical(connection);
  await hub.saveSecret(token("value-one-0001"));
  const upload = (script: string) =>
    reviewUpload({
      source: "upload",
      files: [
        { path: "SKILL.md", data: btoa("Write a report.") },
        { path: "run.sh", data: btoa(script) },
      ],
    });
  const safe = await upload("echo hello");
  expect(await hub.saveSkillReview(safe)).toBe(true);
  expect(await hub.takeSkillReview(safe.review.reviewId)).toMatchObject({ files: safe.files });
  const unsafe = await upload("echo value-one-0001");
  expect(await hub.saveSkillReview(unsafe)).toBe(false);
  expect(await hub.takeSkillReview(unsafe.review.reviewId)).toBeNull();
  fake.state.infisicalSecrets.clear();
  const unchecked = await upload("echo hello");
  expect(await hub.saveSkillReview(unchecked)).toBe(false);
  expect(await hub.takeSkillReview(unchecked.review.reviewId)).toBeNull();
  expect(logged.join("")).not.toContain("value-one-0001");
});

it("refuses a complete list when a built-in Secret cannot open", async () => {
  const { hub, db } = start();
  await hub.saveSecret(token("value-one-0001", "built-in"));
  db.exec("UPDATE secrets SET name = 'CHANGED'");
  await expect(hub.secretValuesForRedaction({ complete: true })).rejects.toThrow();
});

it("a list for a file that leaves Duck Bot is complete, or there is no list", async () => {
  const { hub } = start();
  await hub.connectInfisical(connection);
  await hub.saveSecret(token("value-one-0001"));
  expect(await hub.secretValuesForRedaction({ complete: true })).toContain("value-one-0001");
  fake.state.infisicalSecrets.clear();
  expect(await hub.secretValuesForRedaction()).toEqual(expect.not.arrayContaining(["value-one-0001"]));
  await expect(hub.secretValuesForRedaction({ complete: true })).rejects.toThrow();
});

it("saves each favorite Model one time for the account, and changes no Model Slot", async () => {
  const { hub, storage } = start();
  const gpt = { vendor: "openai", model: "gpt-5.5" };
  const opus = { vendor: "anthropic", model: "claude-opus-5-5" };
  expect(await hub.getModelFavorites()).toEqual([]);
  // Two Surfaces that did not see the change of the other one.
  await Promise.all([gpt, opus, gpt].map((model) => hub.setModelFavorite({ model, favorite: true })));
  const again = start(storage).hub;
  expect(await again.getModelFavorites()).toEqual([gpt, opus]);
  expect(await again.setModelFavorite({ model: gpt, favorite: false })).toEqual([opus]);
  expect(await again.getModelSlots()).toEqual({ main: null, background: null, backup: null });

  for (let i = 1; i < MAX_MODEL_FAVORITES; i++)
    await again.setModelFavorite({ model: { ...gpt, model: `m-${i}` }, favorite: true });
  await expect(again.setModelFavorite({ model: gpt, favorite: true })).rejects.toThrow("[conflict]");
});

it("offers a suggested Model of the remote catalog, after the live list and the choice of the User", async () => {
  const url = "https://catalog.example.com/models.json";
  const models: Record<string, unknown> = {
    "openai/gpt-9-a": { effort: null, suggested: true },
    "openai/gpt-9-b": { effort: null, suggested: true },
    "openai/gpt-9-quiet": { effort: null },
    "anthropic/nova": { effort: null, suggested: true },
  };
  const KV = {
    get: async (key: string) =>
      key === "model-catalog:v1" ? JSON.stringify({ url, file: { version: 1, models } }) : url,
  };
  const { hub } = start(fakeDoStorage(), { KV: KV as never, MODEL_CATALOG_URL: url });
  const list = async () => (await hub.listVendors())[0]!.models.map((m) => `${m.id} ${m.enabled ? "on" : "off"}`);
  await hub.addVendor({ vendor: "openai", models: ["gpt-5.5"] });
  expect(await list()).toEqual(["gpt-5.5 on", "gpt-9-a on", "gpt-9-b on"]);

  // The User turns one off. The app sends the full list, also the suggestion that did not change.
  const [entry] = await hub.listVendors();
  await hub.updateVendor("openai", {
    models: entry!.models.map((m) => (m.id === "gpt-9-a" ? { ...m, enabled: false } : m)),
  });
  expect(await list()).toEqual(["gpt-5.5 on", "gpt-9-a off", "gpt-9-b on"]);

  // The live list is first: the vendor does not offer `gpt-9-b` to this key.
  const key = {
    name: "OPENAI_API_KEY",
    kind: "model-key",
    vendor: "openai",
    binding: MODEL_KEY_BINDINGS.openai,
    value: "sample-openai-key-0001",
    backend: "built-in",
  };
  await hub.saveSecret(key);
  models["openai/gpt-9-dated"] = { effort: null, suggested: true };
  models["openai/gpt-9-d"] = { effort: null, suggested: true };
  vi.stubGlobal("fetch", async () =>
    Response.json({ data: ["gpt-5.5", "gpt-9-a", "gpt-9-d", "gpt-9-dated-20270101"].map((id) => ({ id })) }),
  );
  await hub.updateVendor("openai", { refresh: true });
  const live = ["gpt-5.5 on", "gpt-9-a off", "gpt-9-d on", "gpt-9-dated-20270101 off", "gpt-9-dated on"];
  expect(await list()).toEqual(live);

  // An entry that is newer than the live list.
  models["openai/gpt-9-c"] = { effort: null, suggested: true };
  expect(await list()).toEqual([...live, "gpt-9-c on"]);

  // A different key can have the Model.
  await hub.saveSecret({ ...key, value: "sample-openai-key-0002" });
  expect(await list()).toContain("gpt-9-b on");
});

it("keeps the type of each Model, and refuses a Model that is not for chat in a Model Slot", async () => {
  const { hub, storage } = start();
  const key = { kind: "model-key", vendor: "openrouter", binding: MODEL_KEY_BINDINGS.openrouter, backend: "built-in" };
  await hub.addVendor({ vendor: "openrouter", models: ["example/banana", "example/chat", "openai/gpt-image-2"] });
  await hub.saveSecret({ ...key, name: "OPENROUTER_API_KEY", value: "sample-openrouter-key-0001" });
  const slot = (model: string) => ({ model: { vendor: "openrouter", model }, effort: "medium" });
  // Saved before the vendor gave a type.
  await hub.setModelSlots({ main: slot("example/banana"), background: null, backup: null });

  const output = {
    "example/banana": "image",
    "example/chat": "text",
    "example/new": "text",
    "example/voice": "speech",
  };
  vi.stubGlobal("fetch", async () =>
    Response.json({
      data: Object.entries(output)
        .reverse()
        .map(([id, first]) => ({ id, architecture: { output_modalities: [first] } })),
    }),
  );
  const list = async () =>
    (await hub.listVendors())[0]!.models.map((m) => `${m.id} ${m.type} ${m.enabled ? "on" : "off"}`);
  await hub.updateVendor("openrouter", { refresh: true });
  const listed = [
    "example/banana image on",
    "example/chat chat on",
    "openai/gpt-image-2 undefined off",
    "example/new chat off",
    "example/voice speech off",
  ];
  expect(await list()).toEqual(listed);

  // An older app sends the list back without types.
  const models = (await hub.listVendors())[0]!.models.map(({ id, enabled }) => ({ id, enabled }));
  await hub.updateVendor("openrouter", { models });
  expect(await list()).toEqual(listed);

  // The saved slot stays valid, and the User can change the other slots.
  const saved = { main: slot("example/banana"), background: slot("example/chat"), backup: null };
  const again = start(storage).hub;
  expect(await again.setModelSlots(saved)).toEqual(saved);
  for (const model of ["example/voice", "openai/gpt-image-2", "typesafe/jev-1.16"])
    for (const name of ["main", "background", "backup"])
      await expect(again.setModelSlots({ ...saved, [name]: slot(model) })).rejects.toThrow("is not a chat model");
  await expect(again.setModelSlots({ ...saved, backup: saved.main })).rejects.toThrow("is not a chat model");
  expect(await again.getModelSlots()).toEqual(saved);
  // One Bot asks with its own slots.
  await expect(again.assertChatModels({ main: slot("example/voice") as never })).rejects.toThrow("[conflict]");
});

it("saves OpenRouter token limits and release dates on refresh and preserves them on updateVendor", async () => {
  const { hub } = start();
  const key = { kind: "model-key", vendor: "openrouter", binding: MODEL_KEY_BINDINGS.openrouter, backend: "built-in" };
  await hub.addVendor({ vendor: "openrouter", models: ["river/river-1-base"] });
  await hub.saveSecret({ ...key, name: "OPENROUTER_API_KEY", value: "sample-openrouter-key-0001" });
  vi.stubGlobal("fetch", async () =>
    Response.json({
      data: [
        {
          id: "river/river-1-base",
          context_length: 1_048_576,
          created: 1_798_811_598,
          top_provider: { max_completion_tokens: 131_072 },
          architecture: { output_modalities: ["text"] },
        },
        {
          id: "moonshotai/kimi-k3.2-flash",
          context_length: 1_048_576,
          created: 1_798_207_066,
          top_provider: { max_completion_tokens: 943_718 },
          architecture: { output_modalities: ["text"] },
        },
      ],
    }),
  );
  await hub.updateVendor("openrouter", { refresh: true });
  const refreshed = (await hub.listVendors())[0]!.models;
  expect(refreshed).toEqual([
    {
      id: "river/river-1-base",
      enabled: true,
      type: "chat",
      contextWindow: 1_048_576,
      maxOutput: 131_072,
      released: "2027-01-01",
    },
    {
      id: "moonshotai/kimi-k3.2-flash",
      enabled: false,
      type: "chat",
      contextWindow: 1_048_576,
      maxOutput: 943_718,
      released: "2026-12-25",
    },
  ]);

  // Saving enabled toggles without metadata fields (or from an older app) preserves the stored limits and dates.
  await hub.updateVendor("openrouter", {
    models: refreshed.map(({ id, enabled }) => ({ id, enabled: !enabled })),
  });
  expect((await hub.listVendors())[0]!.models).toEqual([
    {
      id: "river/river-1-base",
      enabled: false,
      type: "chat",
      contextWindow: 1_048_576,
      maxOutput: 131_072,
      released: "2027-01-01",
    },
    {
      id: "moonshotai/kimi-k3.2-flash",
      enabled: true,
      type: "chat",
      contextWindow: 1_048_576,
      maxOutput: 943_718,
      released: "2026-12-25",
    },
  ]);

  // `modelProvider` exposes the saved live limits so BotAgent can combine them with the Model catalog.
  expect(await hub.modelProvider({ vendor: "openrouter", model: "moonshotai/kimi-k3.2-flash" })).toMatchObject({
    limits: { contextWindow: 1_048_576, maxOutput: 943_718 },
  });
  expect((await hub.modelProvider({ vendor: "openrouter", model: "unknown/model" })).limits).toBeUndefined();
});

it("accepts only a Decision Model as the Decision Model, and keeps it for an older app", async () => {
  const { hub, storage } = start();
  const save = (vendor: "openrouter" | "openai", name: string) =>
    hub.saveSecret({
      kind: "model-key",
      vendor,
      binding: MODEL_KEY_BINDINGS[vendor],
      backend: "built-in",
      name,
      value: "sample-key-0001",
    });
  const model = (vendor: string, id: string) => ({ model: { vendor, model: id } });
  const chat = { main: { ...model("openai", "gpt-5"), effort: "medium" }, background: null, backup: null };
  const decision = model("openrouter", "typesafe/jev-1.16");
  await hub.addVendor({ vendor: "openai", models: ["gpt-5"] });
  await save("openai", "OPENAI_API_KEY");
  // No Advanced Model: the saved settings are the same as before.
  expect(await hub.setModelSlots(chat)).toEqual(chat);

  await expect(hub.setModelSlots({ ...chat, advanced: { decision } })).rejects.toThrow("model_key_missing");
  await hub.addVendor({ vendor: "openrouter", models: ["example/chat"] });
  await save("openrouter", "OPENROUTER_API_KEY");
  for (const [vendor, id, error] of [
    ["openai", "gpt-5", "is not a decision model"],
    ["openrouter", "openai/gpt-image-2", "is not a decision model"],
    ["google", "gemini-decision-1", "cannot use a decision model of this provider"],
  ] as const)
    for (const save of [
      () => hub.setModelSlots({ ...chat, advanced: { decision: model(vendor, id) } }),
      // The same check for the own Model of one Bot.
      () => hub.assertAdvancedModels({ decision: model(vendor, id) } as never),
    ])
      await expect(save()).rejects.toThrow(error);
  expect(await hub.getModelSlots()).toEqual(chat);

  const saved = { ...chat, advanced: { decision } };
  expect(await hub.setModelSlots(saved)).toEqual(saved);
  // An older app does not send the slot.
  expect(await hub.setModelSlots(chat)).toEqual(saved);
  const again = start(storage).hub;
  expect(await again.getModelSlots()).toEqual(saved);
  expect((await again.listVendors()).find((v) => v.vendor === "openrouter")?.models.map((m) => m.id)).toEqual([
    "example/chat",
    "typesafe/jev-1.16",
  ]);
  await expect(again.removeVendor("openrouter")).rejects.toThrow("A Model Slot uses this vendor");
  await again.setModelSlots({ ...chat, advanced: { decision: null } });
  await again.removeVendor("openrouter");
});

it("saves a Speech Model of ElevenLabs with its voice, but never for chat (#216)", async () => {
  const { hub } = start();
  await hub.addVendor({ vendor: "elevenlabs", models: ["eleven_v4"] });
  await hub.saveSecret({
    kind: "model-key",
    vendor: "elevenlabs",
    binding: MODEL_KEY_BINDINGS.elevenlabs,
    backend: "built-in",
    name: "ELEVENLABS_API_KEY",
    value: "sample-speech-key-0001",
  });
  // No chat picker has these Models, so nothing else turns them on.
  expect((await hub.listVendors())[0]!.models).toMatchObject([{ id: "eleven_v4", enabled: true }]);
  const model = { vendor: "elevenlabs", model: "eleven_v4" };
  const slots = { main: null, background: null, backup: null };
  const saved = { ...slots, advanced: { speech: { model, voice: "voice_1" } } };
  expect(await hub.setModelSlots(saved)).toEqual(saved);
  await expect(hub.setModelSlots({ ...slots, main: { model, effort: "medium" } })).rejects.toThrow("[");
});

it("saves an Image Model with its options, and keeps them for an older app (#220)", async () => {
  const { hub, storage } = start();
  await hub.addVendor({ vendor: "openai", models: ["gpt-image-2", "gpt-5"] });
  await hub.saveSecret({
    kind: "model-key",
    vendor: "openai",
    binding: MODEL_KEY_BINDINGS.openai,
    backend: "built-in",
    name: "OPENAI_API_KEY",
    value: "sample-image-key-0001",
  });
  const slots = { main: null, background: null, backup: null };
  const image = { model: { vendor: "openai", model: "gpt-image-2" }, quality: "high", shape: "3:2" };
  const saved = { ...slots, advanced: { image } };
  expect(await hub.setModelSlots(saved)).toEqual(saved);
  // An older app does not know the slot, and saves its other slots.
  expect(await hub.setModelSlots(slots)).toEqual(saved);
  expect(await hub.setModelSlots({ ...slots, advanced: { decision: null } })).toMatchObject(saved);
  expect(await start(storage).hub.getModelSlots()).toMatchObject(saved);
  const chat = { model: { vendor: "openai", model: "gpt-5" } };
  await expect(hub.setModelSlots({ ...slots, advanced: { image: chat } })).rejects.toThrow(
    "gpt-5 is not an image model",
  );
});

it("lists the options that each vendor has for an Image Model (#220)", async () => {
  const { hub } = start();
  const list = (...values: string[]) => ({ type: "enum", values });
  const model = (id: string, supported_parameters: object) => ({ id, supported_parameters });
  const fetched = vi.fn(async () =>
    Response.json({
      data: [
        model("a/levels", {
          quality: list("auto", "low", "high"),
          resolution: list("1K", "2K"),
          aspect_ratio: list("1:1", "2:1"),
        }),
        model("a/sizes", { resolution: list("1K", "2K"), aspect_ratio: list("1:1") }),
        model("a/new", { quality: "a new form" }),
        { id: "a/broken" },
      ],
    }),
  );
  vi.stubGlobal("fetch", fetched);
  const options = (vendor: string, id: string) => hub.pictureOptions({ vendor, model: id });
  expect(await options("openai", "gpt-image-2")).toEqual({
    quality: ["low", "medium", "high"],
    shape: ["1:1", "3:2", "2:3"],
  });
  expect((await options("google", "gemini-3-pro-image")).quality).toEqual(["1K", "2K", "4K"]);
  expect(await options("anthropic", "claude-opus-5-5")).toEqual({ quality: [], shape: [] });
  expect(fetched).not.toHaveBeenCalled();
  await expect(options("openrouter", "a/levels")).rejects.toThrow("[conflict] The options are not available.");
  await hub.addVendor({ vendor: "openrouter", models: ["a/levels"] });
  await hub.saveSecret({
    kind: "model-key",
    vendor: "openrouter",
    binding: MODEL_KEY_BINDINGS.openrouter,
    backend: "built-in",
    name: "OPENROUTER_API_KEY",
    value: "sample-image-key-0002",
  });
  expect(await options("openrouter", "a/levels")).toEqual({ quality: ["low", "high"], shape: ["1:1", "2:1"] });
  // One value is no choice.
  expect(await options("openrouter", "a/sizes")).toEqual({ quality: ["1K", "2K"], shape: [] });
  for (const id of ["a/new", "a/broken", "a/unknown"])
    expect(await options("openrouter", id)).toEqual({ quality: [], shape: [] });
});
