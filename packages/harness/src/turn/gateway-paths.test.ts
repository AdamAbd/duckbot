import {
  ADVANCED_SLOT_VENDORS,
  AdvancedSlot,
  bindingAllows,
  MODEL_KEY_BINDINGS,
  ModelVendor,
  SPEECH_ONLY_VENDORS,
} from "@duckbot/domain";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { sendTestCall } from "../testing/send-test-call";
import { strictVendors } from "../testing/strict-vendors";
import { GATEWAY_REFUSED_MESSAGE, gatewayRefused } from "./ai-gateway";
import { choiceForCall } from "./pictures";
import { listVoices } from "./speech";
import { gatewayHosts, resolveModelEndpoint, type ModelCall } from "./model-router";

/**
 * Where each kind of Model call goes with `AI_GATEWAY_URL`. The strict vendors refuse a path that AI Gateway does not
 * document. A new vendor, or a new API of a vendor, fails the first test until this table has it.
 */
const GATEWAY = "https://gateway.ai.cloudflare.com/v1/acc/gw";
const WORKERS = `https://api.cloudflare.com/client/v4/accounts/${"a".repeat(32)}/ai`;
const ACCOUNT = `${WORKERS}/v1`;
const KEY = "sample-key-0206";
const TOKEN = "sample-gateway-token-0265";

interface Row {
  model: string;
  /** The address of a vendor without a fixed one. */
  base?: string;
  direct: string;
  /** Absent: AI Gateway does not document this call, so it goes to the vendor directly. */
  gateway?: string;
}
const TABLE: Partial<Record<`${ModelVendor} ${ModelCall}`, Row[]>> = {
  "openai chat": [
    {
      model: "gpt-5-mini",
      direct: "https://api.openai.com/v1/chat/completions",
      gateway: `${GATEWAY}/openai/chat/completions`,
    },
    { model: "gpt-6-luna", direct: "https://api.openai.com/v1/responses", gateway: `${GATEWAY}/openai/responses` },
  ],
  "openai image": [
    {
      model: "gpt-image-2",
      direct: "https://api.openai.com/v1/images/generations",
      gateway: `${GATEWAY}/openai/images/generations`,
    },
  ],
  "openai speech": [
    {
      model: "gpt-4o-mini-tts",
      direct: "https://api.openai.com/v1/audio/speech",
      gateway: `${GATEWAY}/openai/audio/speech`,
    },
  ],
  "openai realtime": [{ model: "gpt-realtime-2.1", direct: "https://api.openai.com/v1/realtime/client_secrets" }],
  "openai transcription": [
    {
      model: "whisper-1",
      direct: "https://api.openai.com/v1/audio/transcriptions",
      gateway: `${GATEWAY}/openai/audio/transcriptions`,
    },
  ],
  "anthropic chat": [
    {
      model: "claude-sonnet-5-5",
      direct: "https://api.anthropic.com/v1/messages",
      gateway: `${GATEWAY}/anthropic/v1/messages`,
    },
  ],
  "google chat": [
    {
      model: "gemini-3-flash",
      direct: "https://generativelanguage.googleapis.com/v1beta/models/gemini-3-flash:streamGenerateContent",
      gateway: `${GATEWAY}/google-ai-studio/v1beta/models/gemini-3-flash:streamGenerateContent`,
    },
  ],
  "google image": [
    {
      model: "gemini-nano-banana-3",
      direct: "https://generativelanguage.googleapis.com/v1beta/interactions",
    },
  ],
  "openrouter chat": [
    {
      model: "anthropic/claude-sonnet-5.5",
      direct: "https://openrouter.ai/api/v1/chat/completions",
      gateway: `${GATEWAY}/openrouter/chat/completions`,
    },
  ],
  "openrouter decision": [{ model: "typesafe/jev-1.16", direct: "https://openrouter.ai/api/v1/decisions" }],
  "openrouter image": [{ model: "google/gemini-nano-banana-3", direct: "https://openrouter.ai/api/v1/images" }],
  "workers-ai image": [
    {
      model: "@cf/black-forest-labs/flux-1-schnell",
      base: ACCOUNT,
      direct: `${WORKERS}/run/@cf/black-forest-labs/flux-1-schnell`,
    },
  ],
  "workers-ai speech": [
    { model: "@cf/deepgram/aura-2-en", base: ACCOUNT, direct: `${WORKERS}/run/@cf/deepgram/aura-2-en` },
  ],
  "workers-ai transcription": [
    {
      model: "@cf/openai/whisper-large-v3-turbo",
      base: ACCOUNT,
      direct: `${WORKERS}/run/@cf/openai/whisper-large-v3-turbo`,
    },
  ],
  "workers-ai chat": [
    { model: "deepseek-ai/deepseek-v4.1-flash-1017", base: ACCOUNT, direct: `${ACCOUNT}/chat/completions` },
  ],
  "vercel-ai-gateway image": [
    { model: "openai/gpt-image-2", direct: "https://ai-gateway.vercel.sh/v1/images/generations" },
    { model: "google/gemini-3.1-flash-image-preview", direct: "https://ai-gateway.vercel.sh/v1/chat/completions" },
  ],
  "vercel-ai-gateway speech": [{ model: "deepgram/aura-2", direct: "https://ai-gateway.vercel.sh/v4/ai/speech-model" }],
  "vercel-ai-gateway transcription": [
    { model: "openai/gpt-transcribe", direct: "https://ai-gateway.vercel.sh/v4/ai/transcription-model" },
  ],
  "vercel-ai-gateway chat": [
    { model: "openai/gpt-5-mini", direct: "https://ai-gateway.vercel.sh/v1/chat/completions" },
  ],
  "openai-compatible chat": [
    {
      model: "duck-1",
      base: "https://models.example.org/v1",
      direct: "https://models.example.org/v1/chat/completions",
    },
  ],
  "elevenlabs speech": [
    {
      model: "eleven_flash_v2_5",
      direct: "https://api.elevenlabs.io/v1/text-to-speech/voice1",
      gateway: `${GATEWAY}/elevenlabs/v1/text-to-speech/voice1`,
    },
  ],
};

beforeEach(() => {
  for (const level of ["log", "info", "warn", "error", "debug"] as const)
    vi.spyOn(console, level).mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

it("has each vendor and each kind of call", () => {
  const calls = ModelVendor.options.flatMap((vendor) => [
    ...(SPEECH_ONLY_VENDORS.includes(vendor) ? [] : [`${vendor} chat`]),
    ...AdvancedSlot.options.filter((slot) => ADVANCED_SLOT_VENDORS[slot].includes(vendor)).map((s) => `${vendor} ${s}`),
  ]);
  expect(Object.keys(TABLE).sort()).toEqual(calls.sort());
});

const ROWS = Object.entries(TABLE).flatMap(([name, rows]) => {
  const [vendor, call] = name.split(" ") as [ModelVendor, ModelCall];
  return rows.map((row) => ({ vendor, call, ...row }));
});

it.each(ROWS)("sends a $call to $vendor $model on the documented path", async (row) => {
  const { vendor, call, model, base } = row;
  for (const config of [
    {},
    { AI_GATEWAY_TOKEN: TOKEN },
    { AI_GATEWAY_URL: GATEWAY },
    { AI_GATEWAY_URL: `${GATEWAY}/` },
    { AI_GATEWAY_URL: GATEWAY, AI_GATEWAY_TOKEN: TOKEN },
  ]) {
    const vendors = strictVendors([], config.AI_GATEWAY_TOKEN ? { gatewayToken: TOKEN } : {});
    const redirects: unknown[] = [];
    await sendTestCall(
      call,
      { vendor, model },
      { base, config, apiKey: KEY, voice: vendor === "elevenlabs" ? "voice1" : "luna" },
      (url, init) => {
        redirects.push(init?.redirect);
        return vendors.fetch(url, init);
      },
    );
    expect(vendors.refusals()).toEqual([]);
    expect(vendors.calls).toHaveLength(1);
    const { url, headers } = vendors.calls[0]!;
    const expected = config.AI_GATEWAY_URL ? (row.gateway ?? row.direct) : row.direct;
    if (vendor === "workers-ai" && call !== "chat") {
      expect(vendors.calls[0]!.body).toEqual(
        {
          image: { prompt: "A duck" },
          speech: { text: "Hi", speaker: "luna", encoding: "mp3" },
          transcription: { audio: "AAAAAA==" },
          decision: undefined,
          realtime: undefined,
        }[call],
      );
    }
    if (vendor === "vercel-ai-gateway" && (call === "speech" || call === "transcription")) {
      expect(headers.get("ai-model-id")).toBe(model);
      expect(headers.get("ai-gateway-protocol-version")).toBe("0.0.1");
      expect(headers.get(`ai-${call}-model-specification-version`)).toBe("4");
      expect(vendors.calls[0]!.body).toEqual(
        call === "speech"
          ? { text: "Hi", voice: "luna", language: "en", outputFormat: "mp3" }
          : { audio: "AAAAAA==", mediaType: "audio/webm" },
      );
    }
    if (vendor === "vercel-ai-gateway" && call === "image") {
      const { body } = vendors.calls[0]!;
      if (model === "openai/gpt-image-2") expect(body).toMatchObject({ model, prompt: "A duck" });
      else
        expect(body).toEqual({
          model,
          messages: [{ role: "user", content: "A duck" }],
          modalities: ["text", "image"],
          stream: false,
        });
    }
    expect(url.split("?")[0]).toBe(expected);
    expect(headers.get("cf-aig-collect-log-payload")).toBe(expected.startsWith(GATEWAY) ? "false" : null);
    expect(headers.get("cf-aig-authorization")).toBe(
      expected.startsWith(GATEWAY) && config.AI_GATEWAY_TOKEN ? `Bearer ${TOKEN}` : null,
    );
    expect(url).not.toContain(TOKEN);
    // The key goes only to its host or to the gateway, in the header of the vendor, and not to a redirect.
    const binding = MODEL_KEY_BINDINGS[vendor];
    const host = vendor === "openai-compatible" ? "models.example.org" : binding.host;
    expect(bindingAllows({ ...binding, host }, url, gatewayHosts(config))).toBe(true);
    expect(headers.get(binding.header)).toBe(binding.scheme + KEY);
    expect(url).not.toContain(KEY);
    expect(redirects).toEqual(["manual"]);
  }
});

it("sends the edit of a picture to OpenAI on the documented path", async () => {
  const ref = { vendor: "openai", model: "gpt-image-2" } as const;
  const config = { AI_GATEWAY_URL: GATEWAY, AI_GATEWAY_TOKEN: TOKEN };
  const vendors = strictVendors([], { gatewayToken: TOKEN });
  const source = async () => ({ bytes: new Uint8Array([1, 2, 3]).buffer, mime: "image/png" });
  await sendTestCall("image", ref, { config, apiKey: KEY, source }, vendors.fetch);
  expect(vendors.refusals()).toEqual([]);
  expect(vendors.calls.map((c) => c.url)).toEqual([`${GATEWAY}/openai/images/edits`]);
  expect(vendors.calls[0]!.headers.get("cf-aig-collect-log-payload")).toBe("false");
});

it.each(ROWS.filter((row) => row.gateway))(
  "stops a $call to $vendor $model after one request when the gateway refuses the server",
  async ({ vendor, call, model }) => {
    const vendors = strictVendors([], { gatewayToken: TOKEN });
    const config = { AI_GATEWAY_URL: GATEWAY, AI_GATEWAY_TOKEN: "old-gateway-token" };
    const error = await sendTestCall(call, { vendor, model }, { config, apiKey: KEY }, vendors.fetch).then(
      () => null,
      (e: unknown) => e as Error,
    );
    expect(vendors.calls).toHaveLength(1);
    // A chat has its own problem code (native-adapters.test.ts).
    if (call === "image") expect(error?.message).toBe(GATEWAY_REFUSED_MESSAGE);
    else if (call !== "chat") expect(gatewayRefused(error)).toBe(true);
    expect(String(error)).not.toContain("old-gateway-token");
  },
);

it("sends no gateway token to the server of MODEL_BASE_URL", () => {
  const config = { MODEL_BASE_URL: "http://localhost:4014/v1", AI_GATEWAY_URL: GATEWAY, AI_GATEWAY_TOKEN: TOKEN };
  for (const { vendor, model, base } of ROWS.filter((row) => row.call === "chat"))
    expect(JSON.stringify(resolveModelEndpoint(config, { vendor, model }, base))).not.toContain(TOKEN);
});

it("lists Aura speakers without resolving any key or contacting ElevenLabs", async () => {
  const resolveKey = vi.fn(async () => KEY);
  const voices = await listVoices({}, { vendor: "workers-ai", model: "@cf/deepgram/aura-2-en" }, resolveKey);
  expect(voices).toContainEqual({ id: "luna", name: "Luna" });
  expect(resolveKey).not.toHaveBeenCalled();
});

it("stops an edit before sending a picture to FLUX.1 Schnell", async () => {
  const ref = { vendor: "workers-ai", model: "@cf/black-forest-labs/flux-1-schnell" } as const;
  const key = vi.fn(async () => KEY);
  await expect(choiceForCall({}, ref, {}, true, key)).rejects.toThrow("cannot edit");
  expect(key).not.toHaveBeenCalled();
});

it("uses only local English Aura voices at Vercel, even for an unknown Speech Model", async () => {
  const resolveKey = vi.fn(async () => KEY);
  const ref = { vendor: "vercel-ai-gateway", model: "deepgram/aura-2" } as const;
  expect(await listVoices({}, ref, resolveKey)).toContainEqual({ id: "thalia", name: "Thalia" });
  expect(await listVoices({}, { ...ref, model: "unknown" }, resolveKey)).toEqual([]);
  expect(resolveKey).not.toHaveBeenCalled();
});

it("edits through Vercel Images with the saved key and one source file", async () => {
  const ref = { vendor: "vercel-ai-gateway", model: "openai/gpt-image-2" } as const;
  const source = async () => ({ bytes: new Uint8Array([1, 2, 3]).buffer, mime: "image/png" });
  const vendors = strictVendors([]);
  await sendTestCall("image", ref, { config: { AI_GATEWAY_URL: GATEWAY }, apiKey: KEY, source }, vendors.fetch);
  expect(vendors.calls).toHaveLength(1);
  const { url, body, headers } = vendors.calls[0]!;
  expect(url).toBe("https://ai-gateway.vercel.sh/v1/images/edits");
  expect(body.model).toBe(ref.model);
  expect(body.image ?? body["image[]"]).toBeInstanceOf(Blob);
  expect(headers.get("authorization")).toBe(`Bearer ${KEY}`);
});

it("never follows a URL in a Gemini image answer", async () => {
  const ref = { vendor: "vercel-ai-gateway", model: "google/gemini-3.1-flash-image-preview" } as const;
  const request = vi.fn(async () =>
    Response.json({
      choices: [{ message: { images: [{ type: "image_url", image_url: { url: "https://example.org/remote.png" } }] } }],
    }),
  );
  await expect(sendTestCall("image", ref, { config: {}, apiKey: KEY }, request)).rejects.toThrow("no picture");
  expect(request).toHaveBeenCalledTimes(1);
});
