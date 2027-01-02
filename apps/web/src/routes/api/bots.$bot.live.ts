import { API } from "@duckbot/data";
import { createFileRoute } from "@tanstack/react-router";
import { botBySlug } from "#/server/bots";
import { json, parseBody, preflight, withUser } from "#/server/http";
import { startTry, tooManyTries } from "#/server/tries";

export const Route = createFileRoute("/api/bots/$bot/live")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request, params }) =>
        withUser(request, API.liveTools.path, async (s) => {
          const { stub } = await botBySlug(s.userId, params.bot);
          return json(API.liveTools.response.parse(await stub.liveTools()));
        }),
      PATCH: ({ request, params }) =>
        withUser(request, API.liveAction.path, async (s) => {
          const { stub } = await botBySlug(s.userId, params.bot);
          const input = await parseBody(request, API.liveAction.body);
          if (input instanceof Response) return input;
          return json(API.liveAction.response.parse(await stub.liveAction(input)));
        }),
      POST: ({ request, params }) =>
        withUser(request, API.liveToken.path, async (s) => {
          const { stub } = await botBySlug(s.userId, params.bot);
          const input = await parseBody(request, API.liveToken.body);
          if (input instanceof Response) return input;
          const wait = await startTry([
            ...(input ? [] : [{ id: `live:${s.userId}`, max: 6, windowMs: 60_000 }]),
            { id: `live-total:${s.userId}`, max: 16, windowMs: 60_000 },
          ]);
          if (wait !== null) return tooManyTries(wait);
          const response = json(API.liveToken.response.parse(await stub.liveToken(input?.words)));
          response.headers.set("Cache-Control", "no-store");
          return response;
        }),
      PUT: ({ request, params }) =>
        withUser(request, API.saveCall.path, async (s) => {
          const { stub } = await botBySlug(s.userId, params.bot);
          const input = await parseBody(request, API.saveCall.body);
          if (input instanceof Response) return input;
          return json(await stub.saveCall(input.words, input.call));
        }),
    },
  },
});
