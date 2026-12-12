import { SetDefaultBackendInput } from "@duckbot/data";
import { createFileRoute } from "@tanstack/react-router";
import { hubStub } from "#/server/bots";
import { json, parseBody, preflight, withUser } from "#/server/http";

export const Route = createFileRoute("/api/vault/default")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      PUT: ({ request }) =>
        withUser(request, "/api/vault/default", async (s) => {
          const input = await parseBody(request, SetDefaultBackendInput);
          if (input instanceof Response) return input;
          return json(await (await hubStub(s.userId)).setDefaultBackend(input.backend));
        }),
    },
  },
});
