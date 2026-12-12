import { createFileRoute } from "@tanstack/react-router";
import { LinkTaskThreadInput } from "@duckbot/domain";
import { json, parseBody, preflight, withUser } from "#/server/http";
import { linkTaskThread, taskBoard } from "#/server/tasks";

export const Route = createFileRoute("/api/tasks/$task/thread")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      // Link a Channel Thread for discussion, or open a new one with the Task card.
      PUT: ({ request, params }) =>
        withUser(request, "/api/tasks/:task/thread", async (s) => {
          const input = await parseBody(request, LinkTaskThreadInput);
          if (input instanceof Response) return input;
          return json(await linkTaskThread(s.userId, params.task, input));
        }),
      DELETE: ({ request, params }) =>
        withUser(request, "/api/tasks/:task/thread", async (s) =>
          json(await taskBoard(s.userId).linkThread(params.task, null)),
        ),
    },
  },
});
