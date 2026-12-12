import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { botBySlug } from "#/server/bots";
import { json, parseBody, preflight, withUser } from "#/server/http";

const Input = z.object({ text: z.string().min(1).max(20_000) });

/** Follow-up message to an interactive Desktop Run. */
export const Route = createFileRoute("/api/bots/$bot/coding-runs/$id/input")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      POST: ({ request, params }) =>
        withUser(request, "/api/bots/:bot/coding-runs/:id/input", async (s) => {
          const input = await parseBody(request, Input);
          if (input instanceof Response) return input;
          const { stub } = await botBySlug(s.userId, params.bot);
          await stub.sendCodingInput(params.id, input.text);
          return json({ ok: true });
        }),
    },
  },
});
