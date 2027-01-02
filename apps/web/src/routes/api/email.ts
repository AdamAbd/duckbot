import { hubStub } from "#/server/bots";
import { ConnectEmail, UpdateEmailSettingsInput } from "@duckbot/domain";
import { createFileRoute } from "@tanstack/react-router";
import { settingsRow as ensureEmailSettings, getEmailSettings, updateEmailSettings } from "#/server/email";
import { apiError, json, parseBody, preflight, withUser } from "#/server/http";

/** M8 Settings > Email: Bot addresses, allowed senders, handle, daily send limit. */
export const Route = createFileRoute("/api/email")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request }) =>
        withUser(request, "/api/email", async (s) => json(await getEmailSettings(s.userId, s.user.email))),
      POST: ({ request }) =>
        withUser(request, "/api/email", async (s) => {
          const input = await parseBody(request, ConnectEmail);
          if (input instanceof Response) return input;
          await ensureEmailSettings(s.userId, s.user.email);
          const error = await (await hubStub(s.userId)).changeEmailConnection(input);
          if (error) return apiError("bad_request", error);
          return json(await getEmailSettings(s.userId, s.user.email));
        }),
      PATCH: ({ request }) =>
        withUser(request, "/api/email", async (s) => {
          const input = await parseBody(request, UpdateEmailSettingsInput);
          if (input instanceof Response) return input;
          return json(await updateEmailSettings(s.userId, s.user.email, input));
        }),
    },
  },
});
