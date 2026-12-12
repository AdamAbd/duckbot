import { createFileRoute } from "@tanstack/react-router";
import { json, preflight, withUser } from "#/server/http";
import { taskBoard, USER_ACTOR } from "#/server/tasks";

export const Route = createFileRoute("/api/tasks/$task/release")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      // The User ends a Lease (Task detail `Release`).
      POST: ({ request, params }) =>
        withUser(request, "/api/tasks/:task/release", async (s) =>
          json(await taskBoard(s.userId).release(params.task, USER_ACTOR)),
        ),
    },
  },
});
