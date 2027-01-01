import { MessagesQuery } from "@duckbot/data";
import { createFileRoute } from "@tanstack/react-router";
import { apiError, chatJson, preflight, withUser } from "#/server/http";
import { channelState } from "#/server/surfaces";

export const Route = createFileRoute("/api/channels/$channel/state")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request, params }) =>
        withUser(request, "/api/channels/:channel/state", async (s) => {
          const query = MessagesQuery.safeParse(Object.fromEntries(new URL(request.url).searchParams));
          if (!query.success) return apiError("bad_request", "Invalid page");
          const { page } = query.data;
          const state = await channelState(s.userId, params.channel, page);
          if (!page || state.position === undefined) return chatJson(state);
          const { channel: _directory, ...messages } = state;
          return chatJson(messages);
        }),
    },
  },
});
