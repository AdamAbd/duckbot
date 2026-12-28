import { API } from "@duckbot/data";
import { createFileRoute } from "@tanstack/react-router";
import { and, eq } from "drizzle-orm";
import { auth } from "#/server/auth";
import { startConfirmation } from "#/server/confirm-provider";
import { db, schema } from "#/server/db";
import { apiError, isSameOrigin, json, parseBody, withUser } from "#/server/http";

/** `Confirm it's you` with a linked method. Only in the browser, because the answer sets the state cookie. */
export const Route = createFileRoute("/api/settings/confirm/provider")({
  server: {
    handlers: {
      POST: ({ request }) =>
        withUser(request, API.confirmProvider.path, async (s) => {
          if (!isSameOrigin(request)) return apiError("forbidden", "Use Duck Bot in your browser.");
          const body = await parseBody(request, API.confirmProvider.body);
          if (body instanceof Response) return body;
          const linked = await db
            .select({ id: schema.account.id })
            .from(schema.account)
            .where(and(eq(schema.account.userId, s.userId), eq(schema.account.providerId, body.provider)))
            .get();
          const { origin } = new URL(request.url);
          const back = new URL(body.returnTo, origin);
          if (!linked || body.provider === "credential" || back.origin !== origin)
            return apiError("bad_request", "This way to sign in is not linked.");
          const page = (name: string, value: string) => {
            const url = new URL(back);
            url.searchParams.set(name, value);
            return url.pathname + url.search;
          };
          const headers = new Headers({ "content-type": "application/json", origin });
          for (const name of ["cookie", "authorization"]) {
            const value = request.headers.get(name);
            if (value) headers.set(name, value);
          }
          const res = await startConfirmation(s, () =>
            auth.handler(
              new Request(new URL("/api/auth/link-social", origin), {
                method: "POST",
                headers,
                body: JSON.stringify({
                  provider: body.provider,
                  callbackURL: page("confirmed", "1"),
                  errorCallbackURL: page("confirmFailed", body.provider),
                  disableRedirect: true,
                  // The User sees the account at the provider, also when the browser is signed in there.
                  additionalParams: { prompt: "select_account" },
                }),
              }),
            ),
          );
          const { url } = (await res.json().catch(() => ({}))) as { url?: string };
          if (!res.ok || !url) return apiError("bad_request", "Could not open this way to sign in.");
          const answer = json({ url });
          for (const cookie of res.headers.getSetCookie()) answer.headers.append("set-cookie", cookie);
          return answer;
        }),
    },
  },
});
