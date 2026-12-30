import { readdirSync } from "node:fs";
import { API } from "@duckbot/data";
import { beforeEach, expect, it, vi } from "vite-plus/test";
import { testD1 } from "./test-d1";

const env = vi.hoisted(() => ({ ENVIRONMENT: "production" }) as Record<string, unknown>);
vi.mock("cloudflare:workers", () => ({ env, DurableObject: class {}, waitUntil: () => {} }));
vi.mock("agents", () => ({ Agent: class {}, getAgentByName: vi.fn() }));

const { Route } = await import("../routes/api/health");
const get = (Route.options as unknown as { server: { handlers: { GET: () => Promise<Response> } } }).server.handlers
  .GET;
const { d1, binding } = testD1();
d1.exec("CREATE TABLE d1_migrations (name TEXT)");
beforeEach(() => {
  d1.exec("DELETE FROM d1_migrations");
  const insert = d1.prepare("INSERT INTO d1_migrations VALUES (?)");
  for (const file of readdirSync(new URL("../../../../packages/db/migrations/d1/", import.meta.url))) {
    if (file.endsWith(".sql")) insert.run(file);
  }
  for (const key of Object.keys(env)) delete env[key];
  Object.assign(env, {
    ENVIRONMENT: "production",
    RELEASE_VERSION: "1.2.3",
    DB: binding,
    KV: {},
    R2: {},
    VECTORIZE: {},
    UserHub: {},
    BotAgent: {},
    GroupDO: {},
    ChannelDO: {},
    DesktopRelay: {},
    BETTER_AUTH_SECRET: "private",
    VAULT_MASTER_KEY: "private",
  });
});

it("keeps the monitor live and gives apps only public installation details", async () => {
  const response = await get();
  expect(response.status).toBe(200);
  const body = await response.json();
  expect(body).toEqual({
    ok: true,
    server: "Duck Bot",
    version: "1.2.3",
    minAppVersion: "0.1.0",
    migrations: "current",
    bindings: "ready",
    push: "off",
    email: "off",
  });
  expect(API.health.response.parse(body)).toEqual(body);
});

it("reports a missing production auth Secret and refuses session access", async () => {
  delete env["BETTER_AUTH_SECRET"];
  const response = await get();
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ ok: true, bindings: "missing", migrations: "current" });
  const { getSession } = await import("./auth");
  await expect(getSession(new Headers())).rejects.toThrow("BETTER_AUTH_SECRET is not set");
});

it("detects a skipped migration even if later migrations ran and reports missing bindings separately", async () => {
  d1.exec("DELETE FROM d1_migrations WHERE name = '0003_mcp_oauth.sql'");
  delete env["KV"];
  Object.assign(env, {
    VAPID_PUBLIC_KEY: "public",
    VAPID_PRIVATE_KEY: "private",
    EMAIL_DOMAIN: "private.example",
    EMAIL: {},
  });
  expect(await (await get()).json()).toMatchObject({
    bindings: "missing",
    migrations: "missing",
    push: "on",
    email: "on",
  });
});

it("keeps optional services visible if D1 fails and suppresses error text", async () => {
  env["DB"] = {
    prepare() {
      throw new Error("private");
    },
  };
  const response = await get();
  expect(response.status).toBe(200);
  const body = await response.json();
  expect(body).toMatchObject({ migrations: "unavailable", push: "off", email: "off" });
  expect(JSON.stringify(body)).not.toContain("private");
});

it("answers within one second when D1 hangs", async () => {
  vi.useFakeTimers();
  try {
    env["DB"] = { prepare: () => ({ all: () => new Promise(() => {}) }) };
    const response = get();
    await vi.advanceTimersByTimeAsync(1000);
    expect(await (await response).json()).toMatchObject({ migrations: "timeout", bindings: "ready", email: "off" });
  } finally {
    vi.useRealTimers();
  }
});

it("reports both checks when D1 has no binding", async () => {
  delete env["DB"];
  expect(await (await get()).json()).toMatchObject({ bindings: "missing", migrations: "unavailable" });
});

it("distinguishes a new database without migration history from a failed query", async () => {
  env["DB"] = testD1().binding;
  expect(await (await get()).json()).toMatchObject({ migrations: "missing" });
});

it("keeps Web Push and the server ready without Vectorize or Android push", async () => {
  delete env["VECTORIZE"];
  Object.assign(env, { VAPID_PUBLIC_KEY: "public", VAPID_PRIVATE_KEY: "private" });
  expect(await (await get()).json()).toMatchObject({ bindings: "ready", push: "on" });
});
