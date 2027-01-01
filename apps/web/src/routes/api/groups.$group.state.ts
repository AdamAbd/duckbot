import { MessagesQuery } from "@duckbot/data";
import { createFileRoute } from "@tanstack/react-router";
import { apiError, chatJson, preflight, withUser } from "#/server/http";
import { groupState } from "#/server/surfaces";

export const Route = createFileRoute("/api/groups/$group/state")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request, params }) =>
        withUser(request, "/api/groups/:group/state", async (s) => {
          const query = MessagesQuery.safeParse(Object.fromEntries(new URL(request.url).searchParams));
          if (!query.success) return apiError("bad_request", "Invalid page");
          const { page } = query.data;
          const state = await groupState(s.userId, params.group, page);
          if (!page || state.position === undefined) return chatJson(state);
          const { group: _directory, ...messages } = state;
          return chatJson(messages);
        }),
    },
  },
});
