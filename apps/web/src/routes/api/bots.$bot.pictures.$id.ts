import { MakePictureAgainInput } from "@duckbot/domain";
import { createFileRoute } from "@tanstack/react-router";
import { botBySlug } from "#/server/bots";
import { json, parseBody, preflight, withUser } from "#/server/http";

/**
 * One picture that this Bot made (#220), also in a Group or a Channel. The client sends only the ID and the attempt that
 * the User sees. The Bot has the description.
 */
export const Route = createFileRoute("/api/bots/$bot/pictures/$id")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      /** `Try again` and `Make again`. The answer comes before the picture. */
      POST: ({ request, params }) =>
        withUser(request, "/api/bots/:bot/pictures/:id", async (s) => {
          const body = await parseBody(request, MakePictureAgainInput);
          if (body instanceof Response) return body;
          const { stub } = await botBySlug(s.userId, params.bot);
          return json(await stub.makePictureAgain(params.id, body.attempt));
        }),
      /** `Not now` on the card without an Image Model, and `Stop` during `Make again`. */
      DELETE: ({ request, params }) =>
        withUser(request, "/api/bots/:bot/pictures/:id", async (s) => {
          const { stub } = await botBySlug(s.userId, params.bot);
          await stub.closePicture(params.id);
          return json({ ok: true });
        }),
    },
  },
});
