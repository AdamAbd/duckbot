import { UpdateEmailSettingsInput } from "@duckbot/domain";
import { createFileRoute } from "@tanstack/react-router";
import { getEmailSettings, updateEmailSettings } from "#/server/email";
import { json, parseBody, preflight, withUser } from "#/server/http";

/** M8 Settings > Email: Bot addresses, allowed senders, handle, daily send limit. */
export const Route = createFileRoute("/api/email")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request }) =>
        withUser(request, "/api/email", async (s) => json(await getEmailSettings(s.userId, s.user.email))),
      PATCH: ({ request }) =>
        withUser(request, "/api/email", async (s) => {
          const input = await parseBody(request, UpdateEmailSettingsInput);
          if (input instanceof Response) return input;
          return json(await updateEmailSettings(s.userId, s.user.email, input));
        }),
    },
  },
});
