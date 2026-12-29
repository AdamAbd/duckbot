import { MODEL_KEY_NAMES, type ModelRef } from "@duckbot/domain";
import { gatewayFetch, gatewayHeaders, sendTestCall } from "@duckbot/harness/testing";
import { expect, it } from "vite-plus/test";

/**
 * One very small paid call for each vendor and protocol through a real AI Gateway, with the code of Duck Bot. Only the
 * owner runs it, with their own keys (docs/testing.md "Live AI Gateway test"). A vendor without a key is skipped.
 * It shows the path and the HTTP status, never a key or an answer.
 */
const CALLS: { call: "chat" | "speech"; ref: ModelRef; voice?: string }[] = [
  // Chat Completions. The next one uses Responses.
  { call: "chat", ref: { vendor: "openai", model: "gpt-5.2" } },
  { call: "chat", ref: { vendor: "openai", model: "gpt-6-luna" } },
  { call: "chat", ref: { vendor: "anthropic", model: "claude-haiku-5-5" } },
  { call: "chat", ref: { vendor: "google", model: "gemini-3.1-flash-lite" } },
  { call: "chat", ref: { vendor: "openrouter", model: "google/gemini-3.1-flash-lite" } },
  // No speech call to OpenAI: it stops these Models on 6 January 2027.
  // The voice in the example of Cloudflare for ElevenLabs.
  { call: "speech", ref: { vendor: "elevenlabs", model: "eleven_flash_v2_5" }, voice: "JBFqnCBsd6RMkjVDRZzb" },
];

const url = process.env.AI_GATEWAY_URL?.trim() ?? "";
/** Empty for a gateway without authentication. */
const token = process.env.AI_GATEWAY_TOKEN?.trim() ?? "";
const config = { AI_GATEWAY_URL: url, ...(token ? { AI_GATEWAY_TOKEN: token } : {}) };
const keyOf = ({ vendor }: ModelRef) => process.env[MODEL_KEY_NAMES[vendor]]?.trim() ?? "";

it("has the address of a real gateway and one key or more", () => {
  expect(url).toMatch(/^https:\/\/gateway\.ai\.cloudflare\.com\/v1\/[a-f0-9]{32}\/[\w-]+\/?$/);
  expect(CALLS.some(({ ref }) => keyOf(ref))).toBe(true);
});

/** Asks OpenAI for its Model list with a wrong key. It costs nothing. */
const wrongKey = async (used: typeof config) => {
  const headers = { ...gatewayHeaders(used), authorization: "Bearer wrong-key" };
  return (await gatewayFetch(used)(`${url.replace(/\/$/, "")}/openai/models`, { headers, redirect: "manual" })).status;
};

// Cloudflare does not document how these two answers are different (`packages/harness/src/turn/ai-gateway.ts`).
it.skipIf(!url)("a key that the vendor refuses is a problem of the key", async () => {
  expect(await wrongKey(config)).toBe(401);
});
it.skipIf(!url || !token)("a token that the gateway refuses is a problem of the server", async () => {
  expect(await wrongKey({ AI_GATEWAY_URL: url, AI_GATEWAY_TOKEN: "wrong-token" })).toBe(424);
});

for (const { call, ref, voice } of CALLS)
  it.skipIf(!url || !keyOf(ref))(`${call}: ${ref.vendor} ${ref.model}`, async () => {
    const seen: string[] = [];
    // One request only: the SDKs of OpenAI and Anthropic would send a failed one again.
    const once: typeof fetch = async (input, init) => {
      if (seen.length > 0) throw new Error("The test sends one request for each vendor");
      const { pathname } = new URL(input instanceof Request ? input.url : input);
      seen.push(pathname.split("/").slice(4).join("/"));
      const res = await fetch(input, init);
      seen.push(String(res.status));
      return res;
    };
    let ended = "done";
    await sendTestCall(call, ref, { config, apiKey: keyOf(ref), ...(voice ? { voice } : {}) }, once).catch(
      () => (ended = "failed"),
    );
    console.log(`${ref.vendor} ${ref.model}: ${seen.join(" -> ")}, ${ended}`);
    expect({ status: seen[1], ended }).toEqual({ status: "200", ended: "done" });
  });
