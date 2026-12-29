import { APIError } from "better-auth/api";
import { beforeEach, expect, it, vi } from "vite-plus/test";

/** Better Auth decides about the address of the agent. This test gives its answers to `decideConsent`. */
const h = vi.hoisted(() => ({
  answer: async (): Promise<{ url?: string }> => ({}),
  undo: vi.fn(),
  session: async (): Promise<object | null> => ({}),
}));
vi.mock("./auth", () => ({
  auth: { api: { oauth2Consent: () => h.answer() } },
  getSession: () => h.session(),
}));
vi.mock("./agent-access", () => ({ rememberConsent: async () => h.undo }));
vi.mock("./bots", () => ({}));
vi.mock("./surfaces", () => ({}));
vi.mock("./tasks", () => ({}));
vi.mock("./db", () => ({ db: {}, schema: {} }));
vi.mock("./control-plane-config", () => ({}));
vi.mock("@duckbot/harness", () => ({ RPC_ERROR: /^$/, errorFields: () => ({}), logEvent: () => {} }));

const { decideConsent } = await import("./control-plane");

const CALLBACK = "http://127.0.0.1:47123/callback";
const oauthQuery = new URLSearchParams({ client_id: "agent", redirect_uri: CALLBACK }).toString();
const decide = (accept: boolean) => decideConsent("user_1", new Headers(), { accept, oauthQuery });
const EXPIRED = "[bad_request] This link has expired. Start again from the agent.";

beforeEach(() => {
  h.answer = async () => ({});
  h.undo.mockReset();
  h.session = async () => ({});
});

it("gives the answer to the registered address of the agent", async () => {
  h.answer = async () => ({ url: `${CALLBACK}?code=abc` });
  expect(await decide(true)).toEqual({ url: `${CALLBACK}?code=abc` });
  expect(h.undo).not.toHaveBeenCalled();
  h.answer = async () => ({ url: `${CALLBACK}?error=access_denied` });
  expect(await decide(false)).toEqual({ url: `${CALLBACK}?error=access_denied` });
});

it.each([
  "https://duckbot.test/api/auth/error?error=access_denied",
  "http://127.0.0.1:47123/other?error=access_denied",
  "http://evil.example.org/callback?error=access_denied",
])("gives no address on Deny when Better Auth does not use the one of the agent: %s", async (url) => {
  h.answer = async () => ({ url });
  expect(await decide(false)).toEqual({ url: null });
});

it("says that the link has expired when Better Auth refuses the request", async () => {
  h.answer = async () => Promise.reject(new APIError("BAD_REQUEST", { error: "invalid_signature" }));
  await expect(decide(true)).rejects.toThrow(EXPIRED);
  await expect(decide(false)).rejects.toThrow(EXPIRED);
  // The agent changed its address after it made the link.
  h.answer = async () => ({ url: "https://duckbot.test/api/auth/error?error=invalid_redirect" });
  await expect(decide(true)).rejects.toThrow(EXPIRED);
  expect(h.undo).toHaveBeenCalledTimes(2);
});

it("gives no access when a password reset ended the session during the Allow", async () => {
  h.answer = async () => {
    h.session = async () => null;
    return { url: `${CALLBACK}?code=abc` };
  };
  await expect(decide(true)).rejects.toThrow(EXPIRED);
  expect(h.undo).toHaveBeenCalledOnce();
});

it("takes the consent back when the check of the session fails", async () => {
  h.answer = async () => ({ url: `${CALLBACK}?code=abc` });
  h.session = async () => Promise.reject(new TypeError("no database"));
  await expect(decide(true)).rejects.toThrow("no database");
  expect(h.undo).toHaveBeenCalledOnce();
});

it("does not hide a failure of the server", async () => {
  h.answer = async () => Promise.reject(new TypeError("no database"));
  await expect(decide(true)).rejects.toThrow("no database");
  expect(h.undo).toHaveBeenCalledOnce();
});
