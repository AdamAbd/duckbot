import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { GATEWAY_401 } from "../testing/strict-vendors";
import { GATEWAY_REFUSED_STATUS, gatewayFetch, gatewayHeaders } from "./ai-gateway";

const AI_GATEWAY_URL = "https://gateway.ai.cloudflare.com/v1/acc/gw";
const PAYLOAD = { "cf-aig-collect-log-payload": "false" };
const logs: string[] = [];
beforeEach(() => {
  logs.length = 0;
  vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => void logs.push(JSON.stringify(args)));
});
afterEach(() => vi.restoreAllMocks());

it("adds the token only when it is there and can be in a header", () => {
  expect(gatewayHeaders({ AI_GATEWAY_TOKEN: " token-1\n" })).toEqual({
    ...PAYLOAD,
    "cf-aig-authorization": "Bearer token-1",
  });
  // The error of `fetch` for the last two would show the token.
  for (const AI_GATEWAY_TOKEN of [undefined, "", "  ", "token\n1", "tokén"])
    expect(gatewayHeaders(AI_GATEWAY_TOKEN === undefined ? {} : { AI_GATEWAY_TOKEN })).toEqual(PAYLOAD);
});

const answer = async (url: string, status: number, body: unknown) => {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  const res = await gatewayFetch({ AI_GATEWAY_URL }, async () => new Response(text, { status }))(url);
  return { status: res.status, same: (await res.text()) === text };
};
const VIA = `${AI_GATEWAY_URL}/openai/responses`;

it.each([
  ["no token or a wrong one", 401, GATEWAY_401],
  ["another list name", 401, { success: false, errors: [{ code: 10000, message: "Authentication error" }] }],
  ["AI Gateway off for the account", 403, { success: false, error: [{ code: 2042, message: "Not enabled" }] }],
  ["no JSON", 401, "Unauthorized"],
  ["nothing", 401, ""],
])("finds a refusal of the gateway: %s", async (_name, status, body) => {
  expect(await answer(VIA, status, body)).toEqual({ status: GATEWAY_REFUSED_STATUS, same: false });
  expect(logs).toEqual([expect.stringContaining("models.gateway_refused")]);
});

it.each([
  ["OpenAI", 401, { error: { message: "Incorrect API key provided", code: "invalid_api_key" } }],
  ["Anthropic", 401, { type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } }],
  ["Google", 403, [{ error: { code: 403, status: "PERMISSION_DENIED" } }]],
  ["OpenRouter", 401, { error: { code: 401, message: "User not found." } }],
  ["ElevenLabs", 401, { detail: { status: "invalid_api_key", message: "Invalid API key" } }],
  [
    "the gateway for a vendor",
    401,
    {
      success: false,
      error: [{ code: 2009, message: "Credential error: your credential is invalid or was rejected by the provider" }],
    },
  ],
])("does not change the refusal of a key: %s", async (_name, status, body) => {
  expect(await answer(VIA, status, body)).toEqual({ status, same: true });
  expect(logs).toEqual([]);
});

it("does not change other answers of the gateway, or the 401 of a direct address", async () => {
  expect(await answer(VIA, 500, GATEWAY_401)).toEqual({ status: 500, same: true });
  // Workers AI has the same format, and its key is from the User.
  for (const url of [
    "https://api.cloudflare.com/client/v4/accounts/a/ai/v1/chat/completions",
    `${AI_GATEWAY_URL}-of-a-user/openai/responses`,
    "https://gateway.ai.cloudflare.com.example.org/v1/acc/gw/openai/responses",
  ])
    expect(await answer(url, 401, GATEWAY_401)).toEqual({ status: 401, same: true });
});
