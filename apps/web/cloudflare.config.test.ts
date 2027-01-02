import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import config from "./cloudflare.config";

beforeEach(() => {
  for (const key of [
    "DUCKBOT_D1_ID",
    "DUCKBOT_D1_ID_NORTH",
    "DUCKBOT_D1_ID_SOUTH",
    "DUCKBOT_VECTORIZE",
    "DUCKBOT_FCM",
    "DUCKBOT_FCM_PROJECT_ID",
    "DUCKBOT_FCM_PROVIDER",
  ])
    vi.stubEnv(key, undefined);
});
afterEach(() => vi.unstubAllEnvs());

function production(name?: string) {
  vi.stubEnv("DUCKBOT_INSTALLATION", name);
  vi.stubEnv("DUCKBOT_PUBLIC_URL", "https://server.example");
  return config({ mode: "production", isPreview: false }).worker;
}

it("isolates two Workers and their stores without reusing the operator database", () => {
  vi.stubEnv("DUCKBOT_D1_ID", "operator-db");
  vi.stubEnv("DUCKBOT_D1_ID_NORTH", "north-db");
  const north = production("north");
  const south = production("south");
  expect(north.env.DB).toEqual({ type: "d1", name: "north", id: "north-db" });
  expect(south.env.DB).toEqual({ type: "d1", name: "south" });
  for (const [name, worker] of [
    ["north", north],
    ["south", south],
  ] as const) {
    expect(worker.name).toBe(`${name}-web`);
    expect(worker.env.KV).toEqual({ type: "kv" });
    expect(worker.env.R2).toEqual({ type: "r2", name: `${name}-web-r2` });
    for (const key of ["BotAgent", "UserHub", "DesktopRelay", "GroupDO", "ChannelDO"] as const) {
      expect(worker.exports[key]).toMatchObject({ type: "durable-object", storage: "sqlite" });
      expect(worker.env[key]).toMatchObject({ worker: worker.name, exportName: key });
    }
  }
});

it("keeps the original resources on upgrade and selects the Memory index per installation", () => {
  vi.stubEnv("DUCKBOT_FCM", "off");
  vi.stubEnv("DUCKBOT_D1_ID", "existing-db");
  const original = production();
  expect(original.name).toBe("duckbot-web");
  expect(original.env.DB).toEqual({ type: "d1", name: "duckbot", id: "existing-db" });
  expect(original.env.KV).toEqual({ type: "kv" });
  expect(original.env.R2).toEqual({ type: "r2" });
  expect(original.env.VECTORIZE).toMatchObject({ name: "duckbot-memory" });
  expect(production("north").env).not.toHaveProperty("VECTORIZE");
  vi.stubEnv("DUCKBOT_VECTORIZE", "on");
  expect(production("north").env.VECTORIZE).toMatchObject({ name: "north-memory" });
  vi.stubEnv("DUCKBOT_VECTORIZE", "off");
  expect(production().env).not.toHaveProperty("VECTORIZE");
});

it("only binds operator push when configured and never forwards it to a second Worker", () => {
  expect(production().env).not.toHaveProperty("FCM_OIDC");
  const provider = "//iam.googleapis.com/projects/123/locations/global/workloadIdentityPools/pool/providers/cloudflare";
  vi.stubEnv("DUCKBOT_FCM_PROJECT_ID", "test-app");
  vi.stubEnv("DUCKBOT_FCM_PROVIDER", provider);
  expect(production().env).toMatchObject({
    FCM_PROJECT_ID: { value: "test-app" },
    FCM_PROVIDER: { value: provider },
    FCM_OIDC: { audience: "https:" + provider },
  });
  expect(production("north").env).not.toHaveProperty("FCM_PROVIDER");
  expect(production("north").env).not.toHaveProperty("FCM_OIDC");
});

it.each(["", "NORTH", "../other", "-north", "north-", "a".repeat(33)])("rejects unsafe names (%s)", (name) => {
  expect(() => production(name)).toThrow("DUCKBOT_INSTALLATION");
});

it("refuses a database ID selected for two installations", () => {
  vi.stubEnv("DUCKBOT_D1_ID", "existing-db");
  vi.stubEnv("DUCKBOT_D1_ID_NORTH", "existing-db");
  expect(() => production("north")).toThrow("DUCKBOT_D1_ID_NORTH");
});

it("rejects an invalid Memory switch and an incomplete operator identity", () => {
  vi.stubEnv("DUCKBOT_VECTORIZE", "no");
  expect(() => production("north")).toThrow("DUCKBOT_VECTORIZE");
  vi.stubEnv("DUCKBOT_VECTORIZE", undefined);
  vi.stubEnv("DUCKBOT_FCM_PROJECT_ID", "test-app");
  expect(() => production()).toThrow("DUCKBOT_FCM_PROVIDER");
});

it("requires an explicit opt-out before removing FCM from an existing operator Worker", () => {
  vi.stubEnv("DUCKBOT_D1_ID", "existing-db");
  expect(() => production()).toThrow("DUCKBOT_FCM");
  vi.stubEnv("DUCKBOT_FCM", "off");
  expect(production().env).not.toHaveProperty("FCM_OIDC");
  vi.stubEnv("DUCKBOT_FCM_PROJECT_ID", "test-app");
  expect(() => production()).toThrow("DUCKBOT_FCM");
});

it("includes every production binding for an installer server with Web Push and Vectorize", async () => {
  const { bindings } = await import("../../packages/cli/worker.cjs");
  vi.stubEnv("DUCKBOT_VECTORIZE", "on");
  const config = production("north");
  const names = bindings(config, { installationId: "north", resourceIds: {} }, "https://server.example")
    .map(({ name }: { name: string }) => name)
    .sort();
  expect(config.env).not.toHaveProperty("BACKUPS");
  expect(config.env).not.toHaveProperty("INSTALLATION_ID");
  expect(names).toEqual([...Object.keys(config.env), "OWNER_SETUP", "INSTALLATION_ID", "BACKUPS"].sort());
});

it("offers server Pairing only after release in production", () => {
  vi.stubEnv("DUCKBOT_CLI_RELEASED", undefined);
  expect(production().env.DUCKBOT_CLI_RELEASED).toMatchObject({ value: "off" });
  for (const mode of ["development", "test"]) {
    expect(config({ mode, isPreview: false }).worker.env.DUCKBOT_CLI_RELEASED).toMatchObject({ value: "on" });
  }
  vi.stubEnv("DUCKBOT_CLI_RELEASED", "on");
  expect(production().env.DUCKBOT_CLI_RELEASED).toMatchObject({ value: "on" });
});
