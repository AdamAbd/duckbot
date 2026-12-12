import { API } from "@duckbot/data";
import { createFileRoute } from "@tanstack/react-router";
import { auth } from "#/server/auth";
import { apiError, json, parseBody, withUser } from "#/server/http";

export const Route = createFileRoute("/api/settings/password")({
  server: {
    handlers: {
      POST: ({ request }) =>
        withUser(request, API.setPassword.path, async (s) => {
          if (
            request.headers.get("origin") !== new URL(request.url).origin ||
            request.headers.get("content-type")?.split(";")[0] !== "application/json"
          )
            return apiError("forbidden", "Use Duck Bot in your browser.");
          const body = await parseBody(request, API.setPassword.body);
          if (body instanceof Response) return body;
          const session = await auth.api.getSession({ headers: request.headers, query: { disableCookieCache: true } });
          if (
            !session?.user.emailVerified ||
            session.user.id !== s.userId ||
            Date.now() - session.session.createdAt.getTime() > 3600000
          )
            return apiError("forbidden", "Sign in again with a verified email first.");
          try {
            await auth.api.setPassword({ headers: request.headers, body });
            return json({ ok: true });
          } catch {
            return apiError("bad_request", "Could not add a password. Check your sign-in methods.");
          }
        }),
    },
  },
});
