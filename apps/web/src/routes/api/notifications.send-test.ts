import { API } from "@duckbot/data";
import { createFileRoute } from "@tanstack/react-router";
import { hubStub } from "#/server/bots";
import { json, preflight, withUser } from "#/server/http";
import { startTry, tooManyTries } from "#/server/tries";

const WINDOW_MS = 10 * 60_000;

export const Route = createFileRoute("/api/notifications/send-test")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      POST: ({ request }) =>
        withUser(request, API.sendTestNotification.path, async (s) => {
          const waitMs = await startTry([{ id: `test-notification:${s.userId}`, max: 5, windowMs: WINDOW_MS }]);
          if (waitMs !== null) return tooManyTries(waitMs);
          return json(await (await hubStub(s.userId)).sendTestNotification());
        }),
    },
  },
});
