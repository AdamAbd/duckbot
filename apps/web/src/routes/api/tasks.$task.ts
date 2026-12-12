import { createFileRoute } from "@tanstack/react-router";
import { UpdateTaskInput } from "@duckbot/domain";
import { json, parseBody, preflight, withUser } from "#/server/http";
import { taskBoard, USER_ACTOR } from "#/server/tasks";

export const Route = createFileRoute("/api/tasks/$task")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request, params }) =>
        withUser(request, "/api/tasks/:task", async (s) => json((await taskBoard(s.userId).find(params.task)).task)),
      // Task detail edits (the User): title, notes, detail, link, labels, dependencies, status.
      PATCH: ({ request, params }) =>
        withUser(request, "/api/tasks/:task", async (s) => {
          const input = await parseBody(request, UpdateTaskInput);
          if (input instanceof Response) return input;
          return json(await taskBoard(s.userId).update(params.task, input, USER_ACTOR));
        }),
    },
  },
});
