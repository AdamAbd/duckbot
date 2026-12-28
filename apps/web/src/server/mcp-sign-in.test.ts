import { beforeEach, expect, it, vi } from "vite-plus/test";

vi.mock("./env", () => ({ env: { BETTER_AUTH_URL: "https://duck.vendor.org/" } }));
// The full package needs the Workers runtime.
vi.mock("@duckbot/harness", async () => ({
  ...(await import("../../../../packages/harness/src/mcp/oauth")),
  ...(await import("../../../../packages/harness/src/observability/log")),
}));
const { mcpCallback, mcpClientMetadataDocument, mcpSignInStart } = await import("./mcp-sign-in");

const id = "11111111-1111-4111-8111-111111111111";
const state = (surface: string) => `${surface}.${id}.${"s".repeat(43)}`;
const session = vi.fn();
const finish = vi.fn();
/** The address of the request is not the configured one: a proxy or an attacker can change it. */
const callback = async (query: Record<string, string>) => {
  const url = `https://other.vendor.org/api/mcp/callback?${new URLSearchParams(query).toString()}`;
  const res = await mcpCallback(new Request(url), { session, finish });
  expect(res.status).toBe(302);
  expect(res.headers.get("referrer-policy")).toBe("no-referrer");
  expect(res.headers.get("cache-control")).toBe("no-store");
  return res.headers.get("location");
};

beforeEach(() => {
  session.mockReset().mockResolvedValue({ userId: "user_1", sessionId: "session_1" });
  finish.mockReset().mockResolvedValue({ id: `mcp_${id}`, status: "connected", problem: null });
});

it("finishes a sign-in of the web with the session of this browser, and opens the tool review", async () => {
  expect(await callback({ state: state("web"), code: "c1", iss: "https://auth.vendor.org" })).toBe(
    `/?settings=apps&mcp=mcp_${id}`,
  );
  expect(finish).toHaveBeenCalledWith(
    "user_1",
    { state: state("web"), code: "c1", iss: "https://auth.vendor.org" },
    "session_1",
  );
});

it("redirects only to fixed pages of Duck Bot (open redirect)", async () => {
  const bad = { redirect: "https://bad.test", next: "//bad.test", returnTo: "https://bad.test" };
  expect(await callback({ state: state("web"), code: "c1", ...bad })).not.toContain("bad.test");
  expect(await callback({ state: state("app"), code: "c1", ...bad })).not.toContain("bad.test");
  expect(await callback({ state: "https://bad.test", code: "c1" })).toBe("/mcp/signed-in#failed");
});

it("shows one failure page for no session, a refused state, and a sign-in that failed", async () => {
  const failed = "/mcp/signed-in#failed";
  const query = { state: state("web"), code: "sample-code-1" };
  session.mockResolvedValueOnce(null);
  expect(await callback(query)).toBe(failed);
  expect(finish).not.toHaveBeenCalled();
  finish.mockResolvedValueOnce({ id: `mcp_${id}`, status: "failed", problem: "No" });
  expect(await callback(query)).toBe(failed);
  const logs = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  finish.mockRejectedValueOnce(new Error("[forbidden] This sign-in link is not valid. Start again."));
  expect(await callback(query)).toBe(failed);
  expect(JSON.stringify(logs.mock.calls)).not.toMatch(/sample-code|ssss/);
});

it("never finishes a sign-in of an app in the browser: it gives the answer to the app", async () => {
  expect(await callback({ state: state("app"), code: "c1", error: "x", other: "y" })).toBe(
    `/mcp/signed-in#state=${state("app")}&code=c1&error=x`,
  );
  expect(session).not.toHaveBeenCalled();
  expect(finish).not.toHaveBeenCalled();
});

it("makes the client document and the callback from the configured address", async () => {
  const start = mcpSignInStart({ sessionId: "session_1" });
  expect(start).toEqual({
    sessionId: "session_1",
    redirectUrl: "https://duck.vendor.org/api/mcp/callback",
    clientMetadataUrl: "https://duck.vendor.org/api/mcp/client-metadata",
  });
  expect(await mcpClientMetadataDocument().json()).toMatchObject({
    // The client ID is the address of the document.
    client_id: start.clientMetadataUrl,
    redirect_uris: [start.redirectUrl],
    token_endpoint_auth_method: "none",
  });
});
