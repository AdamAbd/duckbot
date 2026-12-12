import { createFileRoute } from "@tanstack/react-router";
import { TasksListQuery } from "@duckbot/data";
import { NewTaskInput } from "@duckbot/domain";
import { json, parseBody, parseQuery, preflight, withUser } from "#/server/http";
import { taskBoard } from "#/server/tasks";

export const Route = createFileRoute("/api/tasks")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      // Task List and Kanban (M7): every Bot's Tasks, filtered by Bot, status, and label.
      GET: ({ request }) =>
        withUser(request, "/api/tasks", async (s) => {
          const query = parseQuery(request, TasksListQuery);
          if (query instanceof Response) return query;
          return json(await taskBoard(s.userId).list(query));
        }),
      // The User adds a Task for one Bot from the board.
      POST: ({ request }) =>
        withUser(request, "/api/tasks", async (s) => {
          const input = await parseBody(request, NewTaskInput);
          if (input instanceof Response) return input;
          const { bot, ...task } = input;
          return json(await taskBoard(s.userId).create(bot, task, { kind: "user" }), 201);
        }),
    },
  },
});
