import {
  fixedPictureOptions,
  MAX_MADE_PICTURE_BYTES,
  PictureOption,
  pictureInfo,
  pictureOptionsInUse,
  VENDOR_LABELS,
  VERCEL_CHAT_IMAGE,
  type ModelRef,
  type ModelStop,
  type ModelVendor,
  type PictureChoice,
  type PictureInfo,
  type PictureOptions,
} from "@duckbot/domain";
import {
  buildBaseUsage,
  generateImage,
  resolveMediaPrompt,
  type AnyImageAdapter,
  type ImageGenerationOptions,
  type ImageGenerationResult,
  type TokenUsage,
} from "@tanstack/ai";
import { BaseImageAdapter } from "@tanstack/ai/adapters";
import { createOpenaiImage } from "@tanstack/ai-openai";
import { z } from "zod";
import { GATEWAY_REFUSED_MESSAGE, GATEWAY_REFUSED_STATUS } from "./ai-gateway";
import { resolveAdvancedEndpoint, type RouterConfig } from "./model-router";
import { classifyProviderFailure } from "./provider-problem";
import type { Access, Endpoint } from "./speech";
import { isModelGone, stoppedModelText } from "./stopped-model";

/** The best quality can need some minutes. */
const PICTURE_TIMEOUT_MS = 300_000;
const LIST_TIMEOUT_MS = 10_000;
/** The largest picture as Base64, and some space for the other fields. More does not go into memory. */
const MAX_ANSWER_BYTES = 4 * Math.ceil(MAX_MADE_PICTURE_BYTES / 3) + 1024 * 1024;

// ------------------------------------------------------------ what a Model can do

/** `makes`: it needs no picture. `edits`: it takes a picture. */
interface PictureModel extends PictureOptions {
  makes: boolean;
  edits: boolean;
}

const listOf = z
  .object({ values: z.array(z.string()) })
  .nullish()
  .catch(null);
/** An absent key of `supported_parameters` means that the Model does not have it. */
const ImageModelList = z.object({
  data: z.array(
    z
      .object({
        id: z.string(),
        supported_parameters: z.object({
          quality: listOf,
          resolution: listOf,
          aspect_ratio: listOf,
          output_format: listOf,
          input_references: z.object({ min: z.number().nullish() }).nullish().catch(null),
        }),
      })
      .nullable()
      .catch(null),
  ),
});

/**
 * What one Image Model can do. OpenRouter has a list, and the options of the other vendors are in Duck Bot. `null`: the
 * list does not have this Model, or it makes only drawings that Duck Bot cannot show. As the Model list, this request
 * does not use AI Gateway.
 */
export async function pictureModel(
  config: Pick<RouterConfig, "MODEL_BASE_URL">,
  ref: ModelRef,
  resolveKey: (url: string) => Promise<string>,
): Promise<PictureModel | null> {
  const fixed = fixedPictureOptions(ref);
  if (fixed)
    return {
      ...fixed,
      makes: true,
      edits: ref.vendor !== "workers-ai" && !(ref.vendor === "vercel-ai-gateway" && ref.model === VERCEL_CHAT_IMAGE),
    };
  const { MODEL_BASE_URL } = config;
  const { baseURL } = resolveAdvancedEndpoint(MODEL_BASE_URL ? { MODEL_BASE_URL } : {}, "image", ref);
  const res = await fetch(`${baseURL}/images/models`, {
    headers: { accept: "application/json", authorization: `Bearer ${await resolveKey(baseURL)}` },
    redirect: "manual",
    signal: AbortSignal.timeout(LIST_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Image Model list failed: ${res.status}`);
  const listed = ImageModelList.parse(await res.json()).data.find((m) => m?.id === ref.model);
  if (!listed) throw new PictureProblem("no_model", stoppedModelText(ref.vendor, ref.model, null));
  const can = listed.supported_parameters;
  if (!can || can.output_format?.values.every((format) => format === "svg")) return null;
  // `auto` is the same as no option. One option is no choice.
  const choices = (list: z.infer<typeof listOf>) => {
    const values = (list?.values ?? []).filter((v) => v !== "auto" && PictureOption.safeParse(v).success);
    return values.length > 1 ? values : [];
  };
  const levels = choices(can.quality);
  return {
    quality: levels.length > 0 ? levels : choices(can.resolution),
    shape: choices(can.aspect_ratio),
    makes: !can.input_references?.min,
    edits: Boolean(can.input_references),
  };
}

/** `2K` or `768` is a size, and `high` is a level. */
const isSize = (quality: string) => /^[\d.]+K?$/.test(quality);

// ------------------------------------------------------------------- the vendors

const tokens = z.number().int().min(0).catch(0);
const usageOf = (promptTokens: number, completionTokens: number) =>
  buildBaseUsage({ promptTokens, completionTokens, totalTokens: promptTokens + completionTokens });

/** One POST request for one picture. An error never has the text of the vendor. */
abstract class PictureAdapter extends BaseImageAdapter<string, PictureChoice> {
  constructor(
    protected readonly endpoint: Endpoint,
    protected readonly access: Access,
  ) {
    super(endpoint.model);
  }

  protected async post(url: string, headers: Record<string, string>, body: unknown, signal?: AbortSignal) {
    const res = await this.access.fetch(url, {
      method: "POST",
      headers: { ...this.endpoint.headers, ...headers, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(body),
      ...(signal ? { signal } : {}),
    });
    if (!res.ok) throw new Error(`Picture request failed: ${res.status}`);
    return (await res.json()) as unknown;
  }

  protected answer(b64Json: string | undefined, usage: TokenUsage): ImageGenerationResult {
    // The vendor counts these tokens too.
    if (!b64Json) throw Object.assign(new Error("Picture answer has no picture"), { usage });
    return { id: this.generateId(), model: this.model, images: [{ b64Json }], usage };
  }
}

const inputOf = (prompt: ImageGenerationOptions["prompt"]) => {
  const { text, images } = resolveMediaPrompt(prompt);
  return {
    text,
    images: images.flatMap(({ source }) =>
      source.type === "data" ? [{ data: source.value, mime: source.mimeType || "image/png" }] : [],
    ),
  };
};

/** FLUX.1 Schnell takes a prompt and returns a Base64 picture in the REST result. */
class FluxPictures extends PictureAdapter {
  readonly name = "workers-ai";

  async generateImages({ prompt, abortSignal }: ImageGenerationOptions<PictureChoice>) {
    const { text, images } = inputOf(prompt);
    if (images.length) throw new Error("FLUX.1 Schnell cannot edit a picture");
    const body = await this.post(
      this.endpoint.baseURL,
      { authorization: `Bearer ${this.access.apiKey}` },
      { prompt: text },
      abortSignal,
    );
    const { result } = z.object({ success: z.literal(true), result: z.object({ image: z.string() }) }).parse(body);
    return this.answer(result.image, usageOf(0, 0));
  }
}

/** Gemini returns inline images on the assistant message. Never fetch an address from a Model. */
const VercelImageAnswer = z.object({
  choices: z.array(
    z.object({
      message: z.object({
        images: z.array(
          z.object({
            type: z.literal("image_url"),
            image_url: z.object({ url: z.string() }),
          }),
        ),
      }),
    }),
  ),
  usage: z
    .object({ prompt_tokens: tokens, completion_tokens: tokens })
    .catch({ prompt_tokens: 0, completion_tokens: 0 }),
});

class VercelChatPictures extends PictureAdapter {
  readonly name = "vercel-ai-gateway";

  async generateImages({ prompt, abortSignal }: ImageGenerationOptions<PictureChoice>) {
    const { text, images } = inputOf(prompt);
    if (images.length) throw new Error("This Model only makes new pictures");
    const body = await this.post(
      `${this.endpoint.baseURL}/chat/completions`,
      { authorization: `Bearer ${this.access.apiKey}` },
      { model: this.model, messages: [{ role: "user", content: text }], modalities: ["text", "image"], stream: false },
      abortSignal,
    );
    const { choices, usage } = VercelImageAnswer.parse(body);
    const url = choices[0]?.message.images[0]?.image_url.url;
    const prefix = /^data:image\/(?:png|jpeg|webp);base64,/i.exec(url ?? "");
    return this.answer(
      prefix ? url?.slice(prefix[0].length) : undefined,
      usageOf(usage.prompt_tokens, usage.completion_tokens),
    );
  }
}

const OpenRouterAnswer = z.object({
  data: z.array(z.object({ b64_json: z.string().optional() })).catch([]),
  usage: z
    .object({ prompt_tokens: tokens, completion_tokens: tokens })
    .catch({ prompt_tokens: 0, completion_tokens: 0 }),
});

/**
 * The Images API of OpenRouter: https://openrouter.ai/docs/guides/overview/multimodal/image-generation
 * `openRouterImage` of `@tanstack/ai-openrouter` uses chat, which many Image Models do not have.
 */
class OpenRouterPictures extends PictureAdapter {
  readonly name = "openrouter";

  async generateImages({ prompt, modelOptions = {}, abortSignal }: ImageGenerationOptions<PictureChoice>) {
    const { text, images } = inputOf(prompt);
    const { quality, shape } = modelOptions;
    const body = await this.post(
      `${this.endpoint.baseURL}/images`,
      { authorization: `Bearer ${this.access.apiKey}` },
      {
        model: this.model,
        prompt: text,
        ...(quality ? { [isSize(quality) ? "resolution" : "quality"]: quality } : {}),
        ...(shape ? { aspect_ratio: shape } : {}),
        ...(images.length > 0
          ? {
              input_references: images.map(({ mime, data }) => ({
                type: "image_url",
                image_url: { url: `data:${mime};base64,${data}` },
              })),
            }
          : {}),
      },
      abortSignal,
    );
    const { data, usage } = OpenRouterAnswer.parse(body);
    return this.answer(data[0]?.b64_json, usageOf(usage.prompt_tokens, usage.completion_tokens));
  }
}

const NO_GOOGLE_USAGE = { total_input_tokens: 0, total_output_tokens: 0, total_thought_tokens: 0 };
const GoogleAnswer = z.object({
  status: z.string(),
  steps: z
    .array(
      z.object({
        type: z.string(),
        content: z.array(z.object({ type: z.string(), data: z.string().optional() })).catch([]),
      }),
    )
    .catch([]),
  usage: z
    .object({ total_input_tokens: tokens, total_output_tokens: tokens, total_thought_tokens: tokens })
    .catch(NO_GOOGLE_USAGE),
});

/**
 * The Interactions API of Google: https://ai.google.dev/gemini-api/docs/image-generation
 * `geminiImage` of `@tanstack/ai-gemini` starts a failed request again four times, and the User pays for each one.
 * AI Gateway does not document this API, so the request goes to Google (`GATEWAY_PATHS` in `model-router.ts`).
 */
class GooglePictures extends PictureAdapter {
  readonly name = "google";

  async generateImages({ prompt, modelOptions = {}, abortSignal }: ImageGenerationOptions<PictureChoice>) {
    const { text, images } = inputOf(prompt);
    const { quality, shape } = modelOptions;
    // Google needs the version. `MODEL_BASE_URL` has its own.
    const base = this.endpoint.baseURL.replace(/\/openai$/, "").replace(/\.googleapis\.com$/, "$&/v1beta");
    const body = await this.post(
      `${base}/interactions`,
      { "x-goog-api-key": this.access.apiKey, "api-revision": "2026-05-20" },
      {
        model: this.model,
        input:
          images.length > 0
            ? [{ type: "text", text }, ...images.map(({ mime, data }) => ({ type: "image", data, mime_type: mime }))]
            : text,
        response_format: {
          type: "image",
          ...(shape ? { aspect_ratio: shape } : {}),
          ...(quality ? { image_size: quality } : {}),
        },
        // Google does not keep the description or the picture for a later request.
        store: false,
      },
      abortSignal,
    );
    const { status, steps, usage } = GoogleAnswer.parse(body);
    const made = steps
      .filter((step) => step.type === "model_output")
      .flatMap((step) => step.content)
      .find((part) => part.type === "image" && part.data);
    return this.answer(
      status === "completed" ? made?.data : undefined,
      usageOf(usage.total_input_tokens, usage.total_output_tokens + usage.total_thought_tokens),
    );
  }
}

/** The shapes of OpenAI are these sizes. */
const OPENAI_SIZES: Record<string, string> = { "1:1": "1024x1024", "3:2": "1536x1024", "2:3": "1024x1536" };

function requestFor(ref: ModelRef, endpoint: Endpoint, access: Access, { quality, shape }: PictureChoice) {
  if (ref.vendor === "vercel-ai-gateway" && ref.model === VERCEL_CHAT_IMAGE)
    return { adapter: new VercelChatPictures(endpoint, access), modelOptions: {} };
  if (ref.vendor === "workers-ai") return { adapter: new FluxPictures(endpoint, access), modelOptions: {} };
  if (ref.vendor === "openrouter" || ref.vendor === "google") {
    const Adapter = ref.vendor === "google" ? GooglePictures : OpenRouterPictures;
    const adapter: AnyImageAdapter = new Adapter(endpoint, access);
    return { adapter, modelOptions: { ...(quality ? { quality } : {}), ...(shape ? { shape } : {}) } };
  }
  // The User selects a Model that the vendor lists, also one that the adapter does not know yet.
  const adapter: AnyImageAdapter = createOpenaiImage(
    endpoint.model as Parameters<typeof createOpenaiImage>[0],
    access.apiKey,
    {
      baseURL: endpoint.baseURL,
      defaultHeaders: endpoint.headers,
      fetch: (url, init) => access.fetch(url as RequestInfo, init as RequestInit),
      maxRetries: 0,
      timeout: PICTURE_TIMEOUT_MS,
    },
  );
  // Not `size`: the adapter refuses it for a dated Model ID.
  const size = shape && OPENAI_SIZES[shape];
  return { adapter, modelOptions: { ...(quality ? { quality } : {}), ...(size ? { size } : {}) } };
}

// ------------------------------------------------------------------ problems

/** The picture is not there. `message` is a sentence of Duck Bot for the User, never the text of the vendor. */
export class PictureProblem extends Error {
  override readonly name = "PictureProblem";
  constructor(
    readonly state: "failed" | "refused" | "no_model",
    message: string,
  ) {
    super(message);
  }
}

export const STOPPED_MESSAGE = "The work stopped before the picture was ready.";

/** OpenAI, Google, and OpenRouter. */
const REFUSAL_CODES = new Set([
  "moderation_blocked",
  "content_policy_violation",
  "image_content_policy_violation",
  "refusal",
  "safety",
  "jailbreak",
  "prohibited_content",
  "blocklist",
]);
/** Only these words go to the User. A vendor can send a part of the description as its reason. */
const REASONS: [start: string, label: string][] = [
  ["sexual", "sexual content"],
  ["violence", "violence"],
  ["harassment", "harassment"],
  ["hate", "hate"],
  ["self-harm", "self-harm"],
  ["self_harm", "self-harm"],
  ["illicit", "illegal acts"],
  ["prohibited_content", "content that is not allowed"],
  ["jailbreak", "an attempt to go around its rules"],
  ["blocklist", "a word that is not allowed"],
];

const texts = z.array(z.string()).nullish().catch(null);
const VendorError = z.object({
  error: z.object({
    code: z.unknown().optional(),
    moderation_details: z.object({ categories: texts }).nullish().catch(null),
    metadata: z
      .object({ error_type: z.unknown().optional(), provider_code: z.unknown().optional(), reasons: texts })
      .nullish()
      .catch(null),
  }),
});

/** The vendor declined the description or the picture. `null`: a different problem. */
function refusalOf(vendor: ModelVendor, text: string): PictureProblem | null {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return null;
  }
  const parsed = VendorError.safeParse(body);
  if (!parsed.success) return null;
  const { code, moderation_details: details, metadata } = parsed.data.error;
  const codes = [code, metadata?.error_type, metadata?.provider_code].filter((c) => typeof c === "string");
  const reasons = metadata?.reasons ?? [];
  if (!codes.some((c) => REFUSAL_CODES.has(c)) && reasons.length === 0) return null;
  const found = [...(details?.categories ?? []), ...reasons, ...codes].map((c) => c.toLowerCase());
  const labels = REASONS.filter(([start]) => found.some((c) => c.startsWith(start))).map(([, label]) => label);
  const why = labels.length > 0 ? `: ${[...new Set(labels)].join(", ")}` : "";
  return new PictureProblem(
    "refused",
    `${VENDOR_LABELS[vendor]} declined it${why}. Change the description and send it again.`,
  );
}

function failureOf(
  { vendor, model }: ModelRef,
  stop: PictureJob["stop"],
  status: number,
  text: string,
): PictureProblem {
  if (status === GATEWAY_REFUSED_STATUS) return new PictureProblem("failed", GATEWAY_REFUSED_MESSAGE);
  // The card offers the choice of an Image Model.
  if (isModelGone(`${status} ${text}`, stop))
    return new PictureProblem("no_model", stoppedModelText(vendor, model, stop));
  const name = VENDOR_LABELS[vendor];
  const messages = {
    key_refused: `${name} refused the key. Look at it in Settings.`,
    limit_reached: `The credit or the limit of ${name} is used up.`,
    no_access: `Your key of ${name} has no access to this Model.`,
    unavailable: "The service did not answer.",
  };
  const code = classifyProviderFailure(status, text);
  return new PictureProblem("failed", code ? messages[code] : `${name} could not make this picture.`);
}

const tooLarge = () =>
  new PictureProblem("failed", "The picture is larger than 20 MB, so it was not saved. A lower quality is smaller.");

// ------------------------------------------------------------------ one picture

/**
 * At most one picture to edit and one answer are in memory: a Durable Object has 128 MB, and an answer has at most four
 * pictures. They wait apart: a paid answer must not wait until the vendor finished the edit of another picture.
 */
export class PictureMemory {
  private readonly last = { source: Promise.resolve(), answer: Promise.resolve() };

  /** Call the result when the bytes are not in memory any more. A stop ends the wait. */
  async enter(what: "source" | "answer", signal: AbortSignal): Promise<() => void> {
    const before = this.last[what];
    let leave = () => {};
    this.last[what] = new Promise<void>((resolve) => (leave = resolve));
    let stop = () => {};
    const stopped = new Promise<never>((_resolve, reject) => (stop = () => reject(signal.reason)));
    signal.addEventListener("abort", stop, { once: true });
    try {
      signal.throwIfAborted();
      await Promise.race([before, stopped]);
      return leave;
    } catch (error) {
      void before.then(leave);
      throw error;
    } finally {
      signal.removeEventListener("abort", stop);
    }
  }
}

/** The same body, but it fails after `max` bytes. */
function limited(res: Response, max: number, onLimit: () => void): Response {
  let size = 0;
  const count = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      size += chunk.byteLength;
      if (size <= max) return controller.enqueue(chunk);
      onLimit();
      controller.error(new Error("Picture answer is too large"));
    },
  });
  const headers = new Headers(res.headers);
  headers.delete("content-length");
  headers.delete("content-encoding");
  return new Response(res.body?.pipeThrough(count) ?? null, { status: res.status, headers });
}

export interface PictureJob extends PictureChoice {
  prompt: string;
  /** An edit: reads the picture that the vendor gets. It is in memory only during the request. */
  source?: () => Promise<{ bytes: ArrayBuffer; mime: string }>;
  signal: AbortSignal;
  /** When the vendor stops the Model, if Duck Bot knows it. */
  stop?: ModelStop | null;
  /** The vendor counted these tokens, also for a picture that failed. */
  onUsage: (usage: TokenUsage | undefined) => void;
}

/**
 * One request for one picture, then `save` gets its bytes. The description and the source go only to the vendor of
 * `endpoint`, and nothing here logs them. The User pays, so the request never starts again by itself.
 */
export async function makePicture<T>(
  ref: ModelRef,
  endpoint: Endpoint,
  access: Access,
  memory: PictureMemory,
  job: PictureJob,
  save: (bytes: Uint8Array, info: PictureInfo) => Promise<T>,
): Promise<T> {
  const leaves: (() => void)[] = [];
  let sent = false;
  let answered = false;
  let problem: PictureProblem | null = null;
  const send = async (url: RequestInfo | URL, init?: RequestInit) => {
    if (sent) throw new Error("A paid request never starts again");
    sent = true;
    // Another host must not get the key or the picture.
    const res = await access.fetch(url, { ...init, redirect: "manual" });
    if (!res.ok) {
      const text = await limited(res, 256 * 1024, () => {})
        .text()
        .catch(() => "");
      problem = refusalOf(ref.vendor, text) ?? failureOf(ref, job.stop, res.status, text);
      return new Response(text, { status: res.status, headers: { "content-type": "application/json" } });
    }
    answered = true;
    leaves.push(await memory.enter("answer", init?.signal ?? job.signal));
    return limited(res, MAX_ANSWER_BYTES, () => (problem = tooLarge()));
  };
  const usageOnce = (usage: TokenUsage | undefined) => {
    if (sent) job.onUsage(usage);
  };
  try {
    let source: { bytes: ArrayBuffer; mime: string } | undefined;
    if (job.source) {
      leaves.push(await memory.enter("source", job.signal));
      source = await job.source();
    }
    const { adapter, modelOptions } = requestFor(ref, endpoint, { ...access, fetch: send as typeof fetch }, job);
    const result = await generateImage({
      adapter,
      prompt: source
        ? [
            { type: "text", content: job.prompt },
            {
              type: "image",
              source: { type: "data", mimeType: source.mime, value: Buffer.from(source.bytes).toString("base64") },
            },
          ]
        : job.prompt,
      modelOptions,
      threadId: `picture_${crypto.randomUUID()}`,
      timeout: PICTURE_TIMEOUT_MS,
      abortSignal: job.signal,
      debug: false,
    }).catch((error: unknown) => {
      usageOnce((error as { usage?: TokenUsage } | null)?.usage);
      throw error;
    });
    usageOnce(result.usage);
    const bytes = Buffer.from(result.images[0]?.b64Json ?? "", "base64");
    if (bytes.byteLength > MAX_MADE_PICTURE_BYTES) throw tooLarge();
    const info = pictureInfo(bytes);
    if (!info) throw new PictureProblem("failed", "The service sent no picture that Duck Bot can show.");
    job.signal.throwIfAborted();
    return await save(bytes, info);
  } catch (error) {
    if (job.signal.aborted) throw new PictureProblem("failed", STOPPED_MESSAGE);
    if (error instanceof PictureProblem) throw error;
    throw (
      problem ?? new PictureProblem("failed", answered ? "The service sent no picture." : "The service did not answer.")
    );
  } finally {
    for (const leave of leaves) leave();
  }
}

/** The saved options that the Model has. Without the list of OpenRouter there is no request: the User could pay for a wrong one. */
export async function choiceForCall(
  config: Pick<RouterConfig, "MODEL_BASE_URL">,
  ref: ModelRef,
  saved: PictureChoice,
  edit: boolean,
  resolveKey: (url: string) => Promise<string>,
): Promise<PictureChoice> {
  let model: PictureModel | null;
  try {
    model = await pictureModel(config, ref, resolveKey);
  } catch (error) {
    if (error instanceof PictureProblem) throw error;
    throw new PictureProblem("failed", "Duck Bot could not check what this Image Model can do. Nothing was sent.");
  }
  // Before the request, so the User pays nothing.
  if (!model)
    throw new PictureProblem("failed", "Duck Bot cannot show the pictures of this Image Model. Choose another one.");
  if (edit && !model.edits)
    throw new PictureProblem("failed", "This Image Model cannot edit a picture. Choose another one in Settings.");
  if (!edit && !model.makes)
    throw new PictureProblem("failed", "This Image Model only edits pictures. Choose another one in Settings.");
  return pictureOptionsInUse(model, saved);
}
