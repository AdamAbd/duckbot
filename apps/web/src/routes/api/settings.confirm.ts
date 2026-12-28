import { API } from "@duckbot/data";
import { logEvent } from "@duckbot/harness";
import { createFileRoute } from "@tanstack/react-router";
import { confirmSession } from "#/server/confirm-session";
import { json, parseBody, preflight, withRecentUser, withUser } from "#/server/http";
import { checkPassword } from "#/server/password";

/** `Confirm it's you`: is it necessary, and the confirmation with the password. */
export const Route = createFileRoute("/api/settings/confirm")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request }) => withRecentUser(request, API.checkSignIn.path, async () => json({ ok: true })),
      POST: ({ request }) =>
        withUser(request, API.confirmPassword.path, async (s) => {
          const body = await parseBody(request, API.confirmPassword.body);
          if (body instanceof Response) return body;
          const account = await checkPassword(s, body.password);
          if (account instanceof Response) return account;
          await confirmSession(s);
          logEvent("info", "auth.confirmed", { userId: s.userId, method: "credential" });
          return json({ ok: true });
        }),
    },
  },
});
