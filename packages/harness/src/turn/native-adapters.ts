import type { AnyTextAdapter, ContentPart, ModelMessage } from "@tanstack/ai";
import { EventType } from "@tanstack/ai";
import { GeminiTextAdapter } from "@tanstack/ai-gemini";
import { OpenRouterTextAdapter } from "@tanstack/ai-openrouter";

/**
 * The adapters of TanStack AI for Google and OpenRouter, with the rules of Duck Bot: one request for each Model
 * call, the headers of AI Gateway, and the HTTP status in each error message (`run-turn.ts` reads it).
 */

export interface NativeOptions {
  apiKey: string;
  baseURL: string;
  headers: Record<string, string>;
  fetch: typeof fetch;
}

/** The status of an error is in `code` when the answer had already started. `run-turn.ts` reads only the message. */
function withStatus<T extends { type: string }>(chunk: T): T {
  if (chunk.type !== EventType.RUN_ERROR) return chunk;
  const { code, message } = chunk as unknown as { code?: string; message: string };
  // The connection ended before the answer did.
  const status = code === "truncated-stream" || code === "incomplete-stream" ? "network" : code;
  if (!status || !/^(\d{3}|network)$/.test(status) || message.startsWith(status)) return chunk;
  return { ...chunk, message: `${status} ${message}` };
}

// ------------------------------------------------------------------- Google

const geminiId = (model: string) => model.replace(/^models\//, "");

/**
 * Effort of Gemini 2.5, in tokens. The later Models take a level. Checked on 29 December 2026 against
 * https://aistudio.google.com/docs/openai (the table) and https://aistudio.google.com/docs/thinking (the limits).
 */
const GEMINI_BUDGETS: Record<string, number> = { low: 1024, medium: 8192, high: 24576 };

export function geminiThinking(model: string, effort: string): Record<string, unknown> {
  if (/^gemini-2\.5(?:-|$)/.test(geminiId(model))) {
    const thinkingBudget = GEMINI_BUDGETS[effort];
    return thinkingBudget ? { thinkingConfig: { thinkingBudget } } : {};
  }
  return { thinkingConfig: { thinkingLevel: effort.toUpperCase() } };
}

/**
 * From Gemini 3 on, Google refuses a request when the first tool call of a step has no thought signature. A call of a
 * different Model has none, and this value is for that case. Checked on 29 December 2026 against
 * https://aistudio.google.com/docs/thought-signatures
 */
const NO_SIGNATURE = "skip_thought_signature_validator";
const needsSignature = (model: string) => /^gemini-(?![12](?:[.-]|$))/.test(geminiId(model));

function withSignatures(messages: ModelMessage[]): ModelMessage[] {
  return messages.map((message) => {
    const [first, ...rest] = message.toolCalls ?? [];
    const metadata = first?.metadata as { thoughtSignature?: string } | undefined;
    if (!first || metadata?.thoughtSignature) return message;
    const signed = { ...first, metadata: { ...metadata, thoughtSignature: NO_SIGNATURE } };
    return { ...message, toolCalls: [signed, ...rest] };
  });
}

// Each Model ID works. The types of the two adapters list only the Models that they know.
type GeminiModel = ConstructorParameters<typeof GeminiTextAdapter>[1];

class GeminiAdapter extends GeminiTextAdapter<GeminiModel> {
  override async *chatStream(options: Parameters<GeminiTextAdapter<GeminiModel>["chatStream"]>[0]) {
    const messages = needsSignature(this.model) ? withSignatures(options.messages) : options.messages;
    for await (const chunk of super.chatStream({ ...options, messages })) {
      // An answer at the token limit is an answer, as in Chat Completions.
      if (chunk.type === EventType.RUN_ERROR && chunk.code === "max_tokens")
        yield {
          type: EventType.RUN_FINISHED as const,
          runId: options.runId ?? "",
          threadId: options.threadId ?? "",
          model: this.model,
          timestamp: Date.now(),
          finishReason: "length" as const,
          ...(chunk.usage ? { usage: chunk.usage } : {}),
        };
      // Without an ID from Google, the adapter makes one from the name of the tool. OpenAI takes 40 characters.
      else if ("toolCallId" in chunk && chunk.toolCallId && chunk.toolCallId.length > 40)
        yield { ...chunk, toolCallId: chunk.toolCallId.slice(-40) };
      else yield withStatus(chunk);
    }
  }
}

export function geminiAdapter(model: string, options: NativeOptions): AnyTextAdapter {
  const send: typeof fetch = async (url, init) => {
    const res = await options.fetch(url, init);
    // The adapter gives the body of an error only, and AI Gateway has no status in it.
    if (!res.ok) throw new Error(`${res.status} ${await res.text().catch(() => "")}`);
    return res;
  };
  return new GeminiAdapter(
    {
      apiKey: options.apiKey,
      // Never the Google Cloud login of the server.
      vertexai: false,
      baseURL: options.baseURL,
      defaultHeaders: { "Content-Type": "application/json", ...options.headers },
      // No `retryOptions`: the adapter sends each request one time.
      httpOptions: { fetch: send } as object,
    },
    model as GeminiModel,
  ) as unknown as AnyTextAdapter;
}

// ------------------------------------------------------------------- OpenRouter

type OpenRouterModel = ConstructorParameters<typeof OpenRouterTextAdapter>[1];
type OpenRouterConfig = ConstructorParameters<typeof OpenRouterTextAdapter<OpenRouterModel>>[0];

class OpenRouterAdapter extends OpenRouterTextAdapter<OpenRouterModel> {
  constructor(config: OpenRouterConfig, model: OpenRouterModel) {
    super(config, model);
    const { chat } = this.orClient;
    const send = chat.send.bind(chat) as (...args: unknown[]) => Promise<unknown>;
    const sendOnce = async (...args: unknown[]) => {
      try {
        return await send(...args);
      } catch (error) {
        if (error instanceof Error && error.name !== "RequestAbortedError") {
          const { statusCode } = error as { statusCode?: number };
          error.message = `${statusCode ?? "network"} ${error.message}`;
        }
        throw error;
      }
    };
    this.orClient = { chat: { send: sendOnce } } as unknown as typeof this.orClient;
  }

  override async *chatStream(options: Parameters<OpenRouterTextAdapter<OpenRouterModel>["chatStream"]>[0]) {
    for await (const chunk of super.chatStream(options)) yield withStatus(chunk);
  }

  /** The adapter refuses a PDF, but the API takes it: https://openrouter.ai/docs/guides/overview/multimodal/pdfs */
  protected override convertContentPart(part: ContentPart) {
    if (part.type !== "document" || part.source.type !== "data") return super.convertContentPart(part);
    const mime = part.source.mimeType || "application/pdf";
    return {
      type: "file",
      file: { filename: "file.pdf", fileData: `data:${mime};base64,${part.source.value}` },
    } as never;
  }
}

export function openRouterAdapter(model: string, options: NativeOptions): AnyTextAdapter {
  const httpClient = {
    request: (request: Request) => {
      for (const [name, value] of Object.entries(options.headers)) request.headers.set(name, value);
      return options.fetch(request, { signal: request.signal });
    },
  };
  return new OpenRouterAdapter(
    {
      apiKey: options.apiKey,
      serverURL: options.baseURL,
      httpClient: httpClient as unknown as NonNullable<OpenRouterConfig["httpClient"]>,
      // The default starts a failed request again for one hour. Duck Bot has the Backup Model, and the User pays.
      retryConfig: { strategy: "none" },
    },
    model as OpenRouterModel,
  ) as unknown as AnyTextAdapter;
}
