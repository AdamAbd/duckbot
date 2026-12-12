import { createFileRoute } from "@tanstack/react-router";
import { MoveTaskInput } from "@duckbot/domain";
import { json, parseBody, preflight, withUser } from "#/server/http";
import { taskBoard, USER_ACTOR } from "#/server/tasks";

export const Route = createFileRoute("/api/tasks/$task/move")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      // Kanban drag (M7). Moving to todo or done ends any Lease.
      POST: ({ request, params }) =>
        withUser(request, "/api/tasks/:task/move", async (s) => {
          const input = await parseBody(request, MoveTaskInput);
          if (input instanceof Response) return input;
          return json(await taskBoard(s.userId).move(params.task, input.status, USER_ACTOR));
        }),
    },
  },
});
