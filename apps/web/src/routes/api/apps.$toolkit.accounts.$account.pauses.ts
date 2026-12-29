import { createFileRoute } from "@tanstack/react-router";
import { accountPauses } from "#/server/app-account";
import { apiError, json, preflight, withUser } from "#/server/http";

const TOOLKIT = /^[a-z0-9_-]{1,64}$/;

export const Route = createFileRoute("/api/apps/$toolkit/accounts/$account/pauses")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request, params }) =>
        withUser(request, "/api/apps/:toolkit/accounts/:account/pauses", async (s) => {
          if (!TOOLKIT.test(params.toolkit)) return apiError("bad_request", "Unknown App");
          const pauses = await accountPauses(s.userId, params.toolkit, params.account);
          return pauses ? json({ pauses }) : apiError("not_found", "This account is not connected");
        }),
    },
  },
});
