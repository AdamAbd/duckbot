import { SaveSecretInput } from "@duckbot/domain";
import { createFileRoute } from "@tanstack/react-router";
import { hubStub } from "#/server/bots";
import { json, parseBody, preflight, readableBy, withUser } from "#/server/http";

export const Route = createFileRoute("/api/vault/secrets")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request }) =>
        withUser(request, "/api/vault/secrets", async (s) =>
          json(readableBy(request, await (await hubStub(s.userId)).listSecrets())),
        ),
      // The value goes straight to the UserHub DO and is sealed there. Never logged or echoed.
      POST: ({ request }) =>
        withUser(request, "/api/vault/secrets", async (s) => {
          const input = await parseBody(request, SaveSecretInput);
          if (input instanceof Response) return input;
          return json(await (await hubStub(s.userId)).saveSecret(input), 201);
        }),
    },
  },
});
