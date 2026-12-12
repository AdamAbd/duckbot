import { createFileRoute } from "@tanstack/react-router";
import { UpdateNotificationSettingsInput } from "@duckbot/domain";
import { hubStub } from "#/server/bots";
import { json, parseBody, preflight, withUser } from "#/server/http";

export const Route = createFileRoute("/api/settings/notifications")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request }) =>
        withUser(request, "/api/settings/notifications", async (s) => {
          return json(await (await hubStub(s.userId)).getNotificationSettings());
        }),
      PUT: ({ request }) =>
        withUser(request, "/api/settings/notifications", async (s) => {
          const input = await parseBody(request, UpdateNotificationSettingsInput);
          if (input instanceof Response) return input;
          return json(await (await hubStub(s.userId)).updateNotificationSettings(input));
        }),
    },
  },
});
