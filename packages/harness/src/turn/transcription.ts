import type { AudioMime } from "@duckbot/domain";
import { generateTranscription, type TokenUsage } from "@tanstack/ai";
import { createOpenaiTranscription } from "@tanstack/ai-openai";
import type { ModelEndpoint } from "./model-router";

/** The User waits for the words. A full recording of 25 MB needs some minutes. */
export const TRANSCRIPTION_TIMEOUT_MS = 180_000;

/**
 * The words of one recording. The audio goes only to the vendor of `endpoint`: nothing here saves it or logs it.
 * An error can have the text of the vendor, so log its name only. A failed request never starts again by itself.
 */
export async function transcribe(
  endpoint: Pick<ModelEndpoint, "baseURL" | "model" | "headers">,
  access: { apiKey: string; fetch: typeof fetch },
  audio: ArrayBuffer,
  mime: AudioMime,
  signal: AbortSignal,
): Promise<{ text: string; usage: TokenUsage | undefined }> {
  const { text, usage } = await generateTranscription({
    // The User selects a Model that the vendor lists, also one that the adapter does not know yet.
    adapter: createOpenaiTranscription(
      endpoint.model as Parameters<typeof createOpenaiTranscription>[0],
      access.apiKey,
      {
        baseURL: endpoint.baseURL,
        defaultHeaders: endpoint.headers,
        // Another host must not get the key or the audio.
        fetch: (url, init) => access.fetch(url as RequestInfo, { ...init, redirect: "manual" } as RequestInit),
        maxRetries: 0,
        timeout: TRANSCRIPTION_TIMEOUT_MS,
      },
    ),
    // The vendor reads the format from the end of the name.
    audio: new File([audio], `recording.${mime.slice("audio/".length)}`, { type: mime }),
    // Each Transcription Model has this format.
    responseFormat: "json",
    threadId: `transcription_${crypto.randomUUID()}`,
    timeout: TRANSCRIPTION_TIMEOUT_MS,
    abortSignal: signal,
    debug: false,
  });
  return { text: text.trim(), usage };
}
