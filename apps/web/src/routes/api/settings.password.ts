import { API } from "@duckbot/data";
import { logEvent } from "@duckbot/harness";
import { createFileRoute } from "@tanstack/react-router";
import { auth } from "#/server/auth";
import { apiError, isSameOrigin, json, parseBody, preflight, withRecentUser } from "#/server/http";
import { changePassword, checkPassword } from "#/server/password";

export const Route = createFileRoute("/api/settings/password")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      /** The first password. */
      POST: ({ request }) =>
        withRecentUser(request, API.setPassword.path, async (s) => {
          if (!isSameOrigin(request)) return apiError("forbidden", "Use Duck Bot in your browser.");
          const body = await parseBody(request, API.setPassword.body);
          if (body instanceof Response) return body;
          if (!s.user.emailVerified) return apiError("forbidden", "Sign in with a verified email first.");
          try {
            await auth.api.setPassword({ headers: request.headers, body });
            return json({ ok: true });
          } catch {
            return apiError("bad_request", "Could not add a password. Check your sign-in methods.");
          }
        }),
      /** The User knows the current password. */
      PATCH: ({ request }) =>
        withRecentUser(request, API.changePassword.path, async (s) => {
          const body = await parseBody(request, API.changePassword.body);
          if (body instanceof Response) return body;
          const account = await checkPassword(s, body.currentPassword);
          if (account instanceof Response) return account;
          if (!(await changePassword(s, account, body.newPassword, body.logOutOthers)))
            return apiError("conflict", "Your password changed on another device. Try again.");
          logEvent("info", "auth.password_changed", { userId: s.userId, loggedOutOthers: body.logOutOthers });
          return json({ ok: true });
        }),
    },
  },
});
