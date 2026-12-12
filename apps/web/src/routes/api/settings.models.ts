import { ECHO_MODEL_ID, ModelSlots } from "@duckbot/domain";
import { echoModelEnabled } from "@duckbot/harness";
import { createFileRoute } from "@tanstack/react-router";
import { hubStub } from "#/server/bots";
import { env } from "#/server/env";
import { json, parseBody, preflight, withUser } from "#/server/http";

export const Route = createFileRoute("/api/settings/models")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request }) =>
        withUser(request, "/api/settings/models", async (s) => json(await (await hubStub(s.userId)).getModelSlots())),
      PUT: ({ request }) =>
        withUser(request, "/api/settings/models", async (s) => {
          const input = await parseBody(request, ModelSlots);
          if (input instanceof Response) return input;
          return json(
            await (
              await hubStub(s.userId)
            ).setModelSlots(input, echoModelEnabled(env) ? { echoModelId: ECHO_MODEL_ID } : {}),
          );
        }),
    },
  },
});
