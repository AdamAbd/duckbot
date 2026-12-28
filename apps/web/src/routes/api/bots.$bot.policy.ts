import { UpdatePolicyInput } from "@duckbot/domain";
import { createFileRoute } from "@tanstack/react-router";
import { withModeForOldApps } from "#/server/advanced-mode";
import { botBySlug } from "#/server/bots";
import { json, parseBody, preflight, withUser } from "#/server/http";

/** `spend` and `destructive` can never be Allow: the BotAgent refuses it (409). */
export const Route = createFileRoute("/api/bots/$bot/policy")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      PATCH: ({ request, params }) =>
        withUser(request, "/api/bots/:bot/policy", async (s) => {
          const input = await parseBody(request, UpdatePolicyInput);
          if (input instanceof Response) return input;
          const { stub } = await botBySlug(s.userId, params.bot);
          return json(await withModeForOldApps(s.userId, await stub.updatePolicy(input)));
        }),
    },
  },
});
