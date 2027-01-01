import { MessagesQuery } from "@duckbot/data";
import { createFileRoute } from "@tanstack/react-router";
import { apiError, chatJson, preflight, withUser } from "#/server/http";
import { channelStub, findChannel } from "#/server/surfaces";

export const Route = createFileRoute("/api/channels/$channel/threads/$thread")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request, params }) =>
        withUser(request, "/api/channels/:channel/threads/:thread", async (s) => {
          const query = MessagesQuery.safeParse(Object.fromEntries(new URL(request.url).searchParams));
          if (!query.success) return apiError("bad_request", "Invalid page");
          const { page } = query.data;
          const channel = await findChannel(s.userId, params.channel);
          return chatJson(await (await channelStub(s.userId, channel.id)).getThread(params.thread, page));
        }),
    },
  },
});
