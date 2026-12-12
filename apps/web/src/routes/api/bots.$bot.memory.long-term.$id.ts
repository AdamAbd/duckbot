import { createFileRoute } from "@tanstack/react-router";
import { UpdateLongTermInput } from "@duckbot/domain";
import { botBySlug } from "#/server/bots";
import { json, parseBody, preflight, withUser } from "#/server/http";

export const Route = createFileRoute("/api/bots/$bot/memory/long-term/$id")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      PATCH: ({ request, params }) =>
        withUser(request, "/api/bots/:bot/memory/long-term/:id", async (s) => {
          // `{ content }` (Phase 1) and `{ shared }` (M5: shared with every Bot of the User).
          const input = await parseBody(request, UpdateLongTermInput);
          if (input instanceof Response) return input;
          const { stub } = await botBySlug(s.userId, params.bot);
          return json(await stub.updateLongTerm(params.id, input));
        }),
      DELETE: ({ request, params }) =>
        withUser(request, "/api/bots/:bot/memory/long-term/:id", async (s) => {
          const { stub } = await botBySlug(s.userId, params.bot);
          await stub.deleteLongTerm(params.id);
          return json({ ok: true });
        }),
    },
  },
});
