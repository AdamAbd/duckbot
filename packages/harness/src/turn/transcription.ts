import type { AudioMime, ModelRef } from "@duckbot/domain";
import { BaseTranscriptionAdapter } from "@tanstack/ai/adapters";
import { z } from "zod";
import { generateTranscription, type TranscriptionOptions, type TokenUsage } from "@tanstack/ai";
import { createOpenaiTranscription } from "@tanstack/ai-openai";
import type { Access, Endpoint } from "./speech";

/** Workers AI wraps the words in result. Vercel needs the media type and returns the words directly. */
class JsonTranscription extends BaseTranscriptionAdapter {
  constructor(
    readonly name: "workers-ai" | "vercel-ai-gateway",
    private readonly mime: AudioMime,
    private readonly endpoint: Endpoint,
    private readonly access: Access,
  ) {
    super(endpoint.model);
  }

  async transcribe({ model, audio, abortSignal }: TranscriptionOptions) {
    if (!(audio instanceof ArrayBuffer)) throw new Error("Expected a recording");
    const response = await this.access.fetch(this.endpoint.baseURL, {
      method: "POST",
      redirect: "manual",
      headers: {
        ...this.endpoint.headers,
        authorization: `Bearer ${this.access.apiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        audio: Buffer.from(audio).toString("base64"),
        ...(this.name === "vercel-ai-gateway" ? { mediaType: this.mime } : {}),
      }),
      ...(abortSignal ? { signal: abortSignal } : {}),
    });
    if (!response.ok) throw new Error(`Transcription request failed: ${response.status}`);
    const words = z.object({ text: z.string() });
    const body: unknown = await response.json();
    const result =
      this.name === "workers-ai"
        ? z.object({ success: z.literal(true), result: words }).parse(body).result
        : words.parse(body);
    return { id: this.generateId(), model, text: result.text };
  }
}

/** The User waits for the words. A full recording of 25 MB needs some minutes. */
export const TRANSCRIPTION_TIMEOUT_MS = 180_000;

/**
 * The words of one recording. The audio goes only to the vendor of `endpoint`: nothing here saves it or logs it.
 * An error can have the text of the vendor, so log its name only. A failed request never starts again by itself.
 */
export async function transcribe(
  ref: ModelRef,
  endpoint: Endpoint,
  access: Access,
  audio: ArrayBuffer,
  mime: AudioMime,
  signal: AbortSignal,
): Promise<{ text: string; usage: TokenUsage | undefined }> {
  const json =
    ref.vendor === "workers-ai" || ref.vendor === "vercel-ai-gateway"
      ? new JsonTranscription(ref.vendor, mime, endpoint, access)
      : null;
  const { text, usage } = await generateTranscription({
    // The User selects a Model that the vendor lists, also one that the adapter does not know yet.
    adapter:
      json ??
      createOpenaiTranscription(endpoint.model as Parameters<typeof createOpenaiTranscription>[0], access.apiKey, {
        baseURL: endpoint.baseURL,
        defaultHeaders: endpoint.headers,
        // Another host must not get the key or the audio.
        fetch: (url, init) => access.fetch(url as RequestInfo, { ...init, redirect: "manual" } as RequestInit),
        maxRetries: 0,
        timeout: TRANSCRIPTION_TIMEOUT_MS,
      }),
    // The vendor reads the format from the end of the name.
    audio: json ? audio : new File([audio], `recording.${mime.slice("audio/".length)}`, { type: mime }),
    // Each Transcription Model has this format.
    responseFormat: "json",
    threadId: `transcription_${crypto.randomUUID()}`,
    timeout: TRANSCRIPTION_TIMEOUT_MS,
    abortSignal: signal,
    debug: false,
  });
  return { text: text.trim(), usage };
}
