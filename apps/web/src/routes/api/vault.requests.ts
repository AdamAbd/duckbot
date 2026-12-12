import { CreateSecretRequestBody } from "@duckbot/data";
import { createFileRoute } from "@tanstack/react-router";
import { findBot, hubStub } from "#/server/bots";
import { json, parseBody, preflight, withUser } from "#/server/http";

/** Open a masked request_secret card. Holds no value: the value is posted to /api/vault/secrets. */
export const Route = createFileRoute("/api/vault/requests")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      POST: ({ request }) =>
        withUser(request, "/api/vault/requests", async (s) => {
          const input = await parseBody(request, CreateSecretRequestBody);
          if (input instanceof Response) return input;
          const { bot: slug, ...rest } = input;
          const bot = await findBot(s.userId, slug);
          return json(await (await hubStub(s.userId)).createSecretRequest(rest, bot.id), 201);
        }),
    },
  },
});
