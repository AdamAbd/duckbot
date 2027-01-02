import { afterEach, expect, it, vi } from "vite-plus/test";

const fail = vi.hoisted(() => () => {
  throw new Error("chat-sample", { cause: "memory-sample secret-sample" });
});
vi.mock("agents", () => ({ Agent: class {} }));
vi.mock("cloudflare:workers", () => ({ env: {}, DurableObject: class {}, waitUntil: vi.fn() }));
vi.mock("@tanstack/react-start/server-entry", () => ({ default: { fetch: fail } }));
vi.mock("./account-deletion", () => ({ registerAccountDeletion: vi.fn(), wakeDueAccounts: fail }));
vi.mock("./email", () => ({ handleInboundEmail: fail }));
vi.mock("./admin", () => ({ canOpenAdmin: fail }));
vi.mock("./control-plane", () => ({ CONTROL_PLANE_PATTERN: /^\/mcp/, handleControlPlane: fail }));
vi.mock("./desktops", () => ({ RELAY_SOCKET_PATTERN: /^\/relay\/(.+)/, handleRelaySocket: fail }));
vi.mock("./surfaces", () => ({
  CHANNEL_SOCKET_PATTERN: /^\/channel\/(.+)/,
  GROUP_SOCKET_PATTERN: /^\/group\/(.+)/,
  handleSurfaceSocket: fail,
}));
vi.mock("./ws", () => ({ CHAT_SOCKET_PATTERN: /^\/ws\/(.+)/, handleChatSocket: fail }));

const { default: worker } = await import("../server");
afterEach(() => vi.restoreAllMocks());

it.each([
  () => worker.scheduled(),
  () => worker.email({} as ForwardableEmailMessage),
  () => worker.fetch(new Request("https://example.test/api/owner?secret-sample")),
  () => worker.fetch(new Request("https://example.test/ws/chat-sample")),
])("strips private text when a Worker event fails", async (call) => {
  const sink = vi.spyOn(console, "error").mockImplementation(() => {});
  const failure = await Promise.resolve()
    .then<unknown>(() => call())
    .catch((error: unknown) => error);
  expect(sink).toHaveBeenCalledTimes(1);
  expect(failure).toBeInstanceOf(Error);
  expect(failure).toHaveProperty("message", "Server operation failed");
  expect((failure as Error).stack).not.toContain("-sample");
  expect((failure as Error).cause).toBeUndefined();
  expect(JSON.stringify(sink.mock.calls)).not.toContain("-sample");
});

it("reports the page exception through the safe logger and keeps the 500 page", async () => {
  const sink = vi.spyOn(console, "error").mockImplementation(() => {});
  const res = await worker.fetch(new Request("https://example.test/"));
  expect(res.status).toBe(500);
  expect(await res.text()).not.toContain("-sample");
  expect(sink).toHaveBeenCalledWith(expect.stringContaining("page.failed"), expect.any(Error));
  expect(JSON.stringify(sink.mock.calls)).not.toContain("-sample");
});

it("closes only installer servers before owner setup", async () => {
  const { env } = await import("./env");
  const sink = vi.spyOn(console, "error").mockImplementation(() => {});
  const paths = ["/api/auth/sign-up/email", "/api/auth/sign-in/email", "/api/owner", "/ws/chat", "/"];
  try {
    Object.assign(env, { OWNER_SETUP: "pending" });
    for (const path of paths) {
      expect((await worker.fetch(new Request("https://example.test" + path))).status).toBe(403);
    }
    expect(sink).not.toHaveBeenCalled();
  } finally {
    Reflect.deleteProperty(env, "OWNER_SETUP");
  }
  expect((await worker.fetch(new Request("https://example.test/"))).status).toBe(500);
});
