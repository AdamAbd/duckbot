import { ACCOUNT_PICTURE_SIZE_TEXT, ACCOUNT_PICTURE_TYPE_TEXT, MAX_ACCOUNT_PICTURE_BYTES } from "@duckbot/domain";
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { accountPictureResponse, removeAccountPicture, saveAccountPicture } from "#/server/account-picture";
import { apiError, json, parseQuery, preflight, readLimited, withUser } from "#/server/http";

const PATH = "/api/me/picture";

/** The picture of the signed-in User (#222). No address has a User ID. */
export const Route = createFileRoute("/api/me/picture")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request }) =>
        withUser(request, PATH, async (s) => {
          const query = parseQuery(request, z.object({ id: z.uuid() }));
          return query instanceof Response ? query : accountPictureResponse(s.userId, query.id);
        }),
      PUT: ({ request }) =>
        withUser(request, PATH, async (s) => {
          const body = await readLimited(request, MAX_ACCOUNT_PICTURE_BYTES);
          if (!body) return apiError("bad_request", ACCOUNT_PICTURE_SIZE_TEXT);
          const picture = await saveAccountPicture(s.userId, new Uint8Array(body));
          return picture ? json({ picture }) : apiError("bad_request", ACCOUNT_PICTURE_TYPE_TEXT);
        }),
      DELETE: ({ request }) =>
        withUser(request, PATH, async (s) => {
          await removeAccountPicture(s.userId);
          return json({ picture: null });
        }),
    },
  },
});
