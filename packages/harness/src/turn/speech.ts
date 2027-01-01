import { fixedVoices, SpeechVoice, voiceInUse, type ModelRef } from "@duckbot/domain";
import { generateSpeech, type AnyTTSAdapter, type TokenUsage, type TTSOptions, type TTSResult } from "@tanstack/ai";
import { BaseTTSAdapter } from "@tanstack/ai/adapters";
import { createOpenaiSpeech } from "@tanstack/ai-openai";
import { z } from "zod";
import { GATEWAY_REFUSED, GATEWAY_REFUSED_STATUS } from "./ai-gateway";
import { resolveAdvancedEndpoint, type ModelEndpoint, type RouterConfig } from "./model-router";
import { isModelGone } from "./stopped-model";

/** The User waits for the audio of at most `MAX_SPEECH_CHARS`. */
export const SPEECH_TIMEOUT_MS = 120_000;
const VOICES_TIMEOUT_MS = 10_000;
/** One page of the list has 100 voices at most. */
const MAX_VOICE_PAGES = 5;

/** Each supported browser and WebView plays MP3, and all vendors make it. */
export const SPEECH_MIME = "audio/mpeg";

export type Endpoint = Pick<ModelEndpoint, "baseURL" | "model" | "headers">;
export interface Access {
  apiKey: string;
  fetch: typeof fetch;
}

/**
 * The text to speech API of ElevenLabs for `generateSpeech()`. `@tanstack/ai-elevenlabs` needs a newer
 * `@tanstack/ai` and two SDKs of the vendor. An error never has the text of the vendor.
 */
class ElevenLabsAdapter extends BaseTTSAdapter {
  readonly name = "elevenlabs";

  constructor(
    private readonly endpoint: Endpoint,
    private readonly access: Access,
  ) {
    super(endpoint.model);
  }

  async generateSpeech({ model, text, voice, abortSignal }: TTSOptions): Promise<TTSResult> {
    const res = await this.access.fetch(
      `${elevenLabsBase(this.endpoint)}/v1/text-to-speech/${encodeURIComponent(voice ?? "")}?output_format=mp3_44100_128`,
      {
        method: "POST",
        headers: {
          ...this.endpoint.headers,
          "xi-api-key": this.access.apiKey,
          "content-type": "application/json",
          accept: SPEECH_MIME,
        },
        body: JSON.stringify({ text, model_id: model }),
        // Another host must not get the key or the text.
        redirect: "manual",
        ...(abortSignal ? { signal: abortSignal } : {}),
      },
    );
    if (res.status === GATEWAY_REFUSED_STATUS) throw new Error(GATEWAY_REFUSED);
    if (!res.ok) {
      const gone = isModelGone(`${res.status} ${await res.text().catch(() => "")}`, null);
      throw new Error(`Speech request failed: ${res.status}${gone ? " model_not_found" : ""}`);
    }
    const audio = Buffer.from(await res.arrayBuffer()).toString("base64");
    return { id: this.generateId(), model, audio, format: "mp3", contentType: SPEECH_MIME };
  }
}

/** The endpoint of AI Gateway for ElevenLabs has no version. */
const elevenLabsBase = ({ baseURL }: Pick<ModelEndpoint, "baseURL">) => baseURL.replace(/\/v1$/, "");

/** Workers AI sends MPEG bytes. Vercel wraps the MP3 in JSON. */
class AuraSpeech extends BaseTTSAdapter {
  constructor(
    readonly name: "workers-ai" | "vercel-ai-gateway",
    private readonly endpoint: Endpoint,
    private readonly access: Access,
  ) {
    super(endpoint.model);
  }

  async generateSpeech({ model, text, voice, abortSignal }: TTSOptions): Promise<TTSResult> {
    const vercel = this.name === "vercel-ai-gateway";
    const res = await this.access.fetch(this.endpoint.baseURL, {
      method: "POST",
      redirect: "manual",
      headers: {
        ...this.endpoint.headers,
        authorization: `Bearer ${this.access.apiKey}`,
        "content-type": "application/json",
        accept: vercel ? "application/json" : SPEECH_MIME,
      },
      body: JSON.stringify(
        vercel ? { text, voice, language: "en", outputFormat: "mp3" } : { text, speaker: voice, encoding: "mp3" },
      ),
      ...(abortSignal ? { signal: abortSignal } : {}),
    });
    if (
      !res.ok ||
      (!vercel && !/^(audio\/(mpeg|mp3)|application\/octet-stream)(;|$)/i.test(res.headers.get("content-type") ?? ""))
    )
      throw new Error(`Speech request failed: ${res.status}`);
    return {
      id: this.generateId(),
      model,
      audio: vercel
        ? z.object({ audio: z.base64() }).parse(await res.json()).audio
        : Buffer.from(await res.arrayBuffer()).toString("base64"),
      format: "mp3",
      contentType: SPEECH_MIME,
    };
  }
}

function speechAdapter(ref: ModelRef, endpoint: Endpoint, access: Access): AnyTTSAdapter {
  if (ref.vendor === "workers-ai" || ref.vendor === "vercel-ai-gateway")
    return new AuraSpeech(ref.vendor, endpoint, access);
  if (ref.vendor === "elevenlabs") return new ElevenLabsAdapter(endpoint, access);
  // The User selects a Model that the vendor lists, also one that the adapter does not know yet.
  return createOpenaiSpeech(endpoint.model as Parameters<typeof createOpenaiSpeech>[0], access.apiKey, {
    baseURL: endpoint.baseURL,
    defaultHeaders: endpoint.headers,
    fetch: (url, init) => access.fetch(url as RequestInfo, { ...init, redirect: "manual" } as RequestInit),
    maxRetries: 0,
    timeout: SPEECH_TIMEOUT_MS,
  });
}

/**
 * The audio of one text, as MP3. The text goes only to the vendor of `endpoint`: nothing here saves or logs the text
 * or the audio. An error can have the text of the vendor, so log its name only. A failed request never starts again
 * by itself, because the User pays.
 */
export async function speak(
  ref: ModelRef,
  endpoint: Endpoint,
  access: Access,
  text: string,
  voice: string,
  signal: AbortSignal,
): Promise<{ audio: ArrayBuffer; usage: TokenUsage | undefined }> {
  const result = await generateSpeech({
    adapter: speechAdapter(ref, endpoint, access),
    text,
    voice,
    format: "mp3",
    threadId: `speech_${crypto.randomUUID()}`,
    timeout: SPEECH_TIMEOUT_MS,
    abortSignal: signal,
    debug: false,
  });
  const audio = Uint8Array.from(Buffer.from(result.audio, "base64")).buffer;
  if (audio.byteLength === 0) throw new Error("Speech answer is empty");
  return { audio, usage: result.usage };
}

const VoicePage = z.object({
  voices: z.array(
    z.object({
      voice_id: z.string(),
      name: z.string().nullish(),
      category: z.string().nullish().catch(null),
      high_quality_base_model_ids: z.array(z.string()).nullish().catch(null),
      fine_tuning: z
        .object({ state: z.record(z.string(), z.unknown()).nullish() })
        .nullish()
        .catch(null),
    }),
  ),
  has_more: z.boolean().catch(false),
  next_page_token: z.string().nullish(),
});
type ListedVoice = z.infer<typeof VoicePage>["voices"][number];

/** A professional copy of a voice works only with the Models that the vendor trained for it. */
const speaksWith = (model: string, v: ListedVoice) =>
  v.category !== "professional" ||
  v.fine_tuning?.state?.[model] === "fine_tuned" ||
  (v.high_quality_base_model_ids?.includes(model) ?? false);

/**
 * The voices of one Speech Model, by name. OpenAI has no list, so its voices are in Duck Bot. `only`: look for this
 * voice. As the Model list, it does not use AI Gateway.
 */
export async function listVoices(
  config: Pick<RouterConfig, "MODEL_BASE_URL">,
  ref: ModelRef,
  resolveKey: (url: string) => Promise<string>,
  only?: string,
): Promise<SpeechVoice[]> {
  const fixed = fixedVoices(ref);
  if (fixed) return fixed;
  if (ref.vendor !== "elevenlabs") return [];
  const { MODEL_BASE_URL } = config;
  const endpoint = resolveAdvancedEndpoint(MODEL_BASE_URL ? { MODEL_BASE_URL } : {}, "speech", ref);
  const headers = { accept: "application/json", "xi-api-key": await resolveKey(endpoint.baseURL) };
  const found = new Map<string, SpeechVoice>();
  let token: string | null | undefined;
  for (let page = 0; page < MAX_VOICE_PAGES; page += 1) {
    const query = new URLSearchParams({
      page_size: "100",
      include_total_count: "false",
      sort: "name",
      sort_direction: "asc",
      ...(only ? { voice_ids: only } : {}),
      ...(token ? { next_page_token: token } : {}),
    });
    const res = await fetch(`${elevenLabsBase(endpoint)}/v2/voices?${query.toString()}`, {
      headers,
      redirect: "manual",
      signal: AbortSignal.timeout(VOICES_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`Voice list failed: ${res.status}`);
    const body = VoicePage.parse(await res.json());
    for (const v of body.voices) {
      const voice = SpeechVoice.safeParse({ id: v.voice_id, name: v.name?.trim().slice(0, 200) || v.voice_id });
      if (voice.success && speaksWith(ref.model, v)) found.set(voice.data.id, voice.data);
    }
    token = body.has_more ? body.next_page_token : null;
    if (!token) break;
  }
  // The first page can have the default voices of the vendor at any place.
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name, "en"));
}

/** The voice for one call: the saved one, or the first one when the Model does not have it. `null`: no voice. */
export async function voiceForCall(
  config: Pick<RouterConfig, "MODEL_BASE_URL">,
  ref: ModelRef,
  saved: string | undefined,
  resolveKey: (url: string) => Promise<string>,
): Promise<string | null> {
  if (saved) {
    try {
      if ((await listVoices(config, ref, resolveKey, saved)).some((v) => v.id === saved)) return saved;
    } catch {
      // The key can have no right to read the list. The vendor then says if the voice is good.
      return saved;
    }
  }
  return listVoices(config, ref, resolveKey).then(
    (voices) => voiceInUse(voices, saved)?.id ?? null,
    () => null,
  );
}
