import { DisconnectAppAccountInput } from "@duckbot/domain";
import { createFileRoute } from "@tanstack/react-router";
import { disconnectAccount } from "#/server/app-account";
import { appsResponse } from "#/server/apps";
import { apiError, json, parseBody, preflight, withUser } from "#/server/http";

const TOOLKIT = /^[a-z0-9_-]{1,64}$/;

export const Route = createFileRoute("/api/apps/$toolkit/accounts/$account/disconnect")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      POST: ({ request, params }) =>
        withUser(request, "/api/apps/:toolkit/accounts/:account/disconnect", async (s) => {
          if (!TOOLKIT.test(params.toolkit)) return apiError("bad_request", "Unknown App");
          const input = await parseBody(request, DisconnectAppAccountInput);
          if (input instanceof Response) return input;
          return (await disconnectAccount(s.userId, params.toolkit, params.account, input.pauses))
            ? json(await appsResponse(s.userId))
            : apiError("conflict", "The Routines of this account changed. Check the list, then try again.");
        }),
    },
  },
});
