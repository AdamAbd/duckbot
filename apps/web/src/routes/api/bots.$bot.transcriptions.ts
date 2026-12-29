import { audioMime, MAX_AUDIO_BYTES } from "@duckbot/domain";
import { createFileRoute } from "@tanstack/react-router";
import { botBySlug } from "#/server/bots";
import { apiError, json, preflight, readLimited, withUser } from "#/server/http";

const TOO_LARGE = "The recording is above 25 MB.";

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
          const audio = await readLimited(request, MAX_AUDIO_BYTES);
          return audio ? json(await stub.transcribe(audio, mime)) : apiError("bad_request", TOO_LARGE);
        }),
    },
  },
});
