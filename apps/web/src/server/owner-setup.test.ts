import { expect, it, vi } from "vite-plus/test";
import { testD1 } from "./test-d1";

const origin = "https://duckbot.example";
const env = {
  DB: testD1().binding,
  BETTER_AUTH_URL: origin,
  TRUSTED_ORIGINS: origin + ",tauri://localhost,duckbot://",
};
vi.mock("./env", () => ({ env, isDevelopment: () => true }));
vi.mock("./bots", () => ({}));
vi.mock("@duckbot/harness", () => ({ logEvent: () => {} }));
const { pendingSetup } = await import("./owner-setup");

it("checks the sign-in callback with Better Auth before owner setup", async () => {
  const probe = (callback: string) =>
    pendingSetup(new Request(origin + "/api/health", { headers: { "Duckbot-Callback": callback } }));
  expect((await probe(origin + "/api/auth/callback/google")).status).toBe(204);
  expect((await probe(origin + "/api/auth/callback/github")).status).toBe(204);
  expect((await probe(origin + ".invalid/api/auth/callback/google")).status).toBe(403);
  expect((await probe("http://duckbot.example/api/auth/callback/github")).status).toBe(403);
});
