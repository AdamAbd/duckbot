import { SPEECH_CUT_HEADER } from "@duckbot/domain";
import type { SpokenReply } from "@duckbot/harness";
import { botStub, listBots, NotFoundError } from "./bots";
import { CORS_HEADERS } from "./http";

/** The audio of one reply. No cache keeps it. */
export function spokenReply({ audio, cut }: SpokenReply): Response {
  return new Response(audio, {
    headers: {
      ...CORS_HEADERS,
      "content-type": "audio/mpeg",
      "cache-control": "no-store",
      ...(cut ? { [SPEECH_CUT_HEADER]: "1" } : {}),
    },
  });
}

/** A reply in a Group or a Channel. Its Bot reads it with its own Speech Model, and the call counts for this Bot. */
export async function readReplyOfBot(userId: string, reply: { botId: string; text: string }): Promise<Response> {
  if (!(await listBots(userId)).some((bot) => bot.id === reply.botId)) throw new NotFoundError("Bot not found");
  return spokenReply(await (await botStub(userId, reply.botId)).readReply(reply.text));
}
