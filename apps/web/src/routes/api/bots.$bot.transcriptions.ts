import { audioMime, MAX_AUDIO_BYTES } from "@duckbot/domain";
import { createFileRoute } from "@tanstack/react-router";
import { botBySlug } from "#/server/bots";
import { apiError, json, preflight, withUser } from "#/server/http";

const TOO_LARGE = "The recording is above 25 MB.";

/** The body, or `null` when it is too large. It stops the upload there: the length in the header can be wrong. */
async function readAudio(request: Request): Promise<ArrayBuffer | null> {
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  for await (const chunk of (request.body ?? []) as AsyncIterable<Uint8Array<ArrayBuffer>>) {
    size += chunk.byteLength;
    if (size > MAX_AUDIO_BYTES) return null;
    chunks.push(chunk);
  }
  return new Blob(chunks).arrayBuffer();
}

/** Speak to type (#213). The audio goes through to the Transcription Model of the Bot. Duck Bot does not store it. */
export const Route = createFileRoute("/api/bots/$bot/transcriptions")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      POST: ({ request, params }) =>
        withUser(request, "/api/bots/:bot/transcriptions", async (s) => {
          const { stub } = await botBySlug(s.userId, params.bot);
          const mime = audioMime(request.headers.get("content-type"));
          if (!mime) return apiError("bad_request", "Duck Bot cannot read this recording.");
          if (Number(request.headers.get("content-length")) > MAX_AUDIO_BYTES)
            return apiError("bad_request", TOO_LARGE);
          const audio = await readAudio(request);
          return audio ? json(await stub.transcribe(audio, mime)) : apiError("bad_request", TOO_LARGE);
        }),
    },
  },
});
