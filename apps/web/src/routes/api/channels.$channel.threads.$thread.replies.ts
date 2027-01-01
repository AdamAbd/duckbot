import { waitUntil } from "cloudflare:workers";
import { PostReplyInput } from "@duckbot/domain";
import { createFileRoute } from "@tanstack/react-router";
import { recordUserActivity } from "#/server/bots";
import { requireChatFiles } from "#/server/chat-files";
import { json, parseBody, preflight, withUser } from "#/server/http";
import { channelStub, findChannel } from "#/server/surfaces";

export const Route = createFileRoute("/api/channels/$channel/threads/$thread/replies")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      POST: ({ request, params }) =>
        withUser(request, "/api/channels/:channel/threads/:thread/replies", async (s) => {
          const input = await parseBody(request, PostReplyInput);
          if (input instanceof Response) return input;
          waitUntil(recordUserActivity(s.userId));
          const channel = await findChannel(s.userId, params.channel);
          await requireChatFiles(s.userId, channel.id, input.attachments);
          return json(await (await channelStub(s.userId, channel.id)).postReply(params.thread, input));
        }),
    },
  },
});
