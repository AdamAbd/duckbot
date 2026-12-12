import { createFileRoute } from "@tanstack/react-router";
import { chiefOfStaff, hubStub } from "#/server/bots";
import { json, preflight, withUser } from "#/server/http";

export const Route = createFileRoute("/api/onboarding")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request }) =>
        withUser(request, "/api/onboarding", async (s) => json(await (await hubStub(s.userId)).getOnboarding())),
      // The body is validated in the UserHub (OnboardingAction) so the state machine owns every rule.
      POST: ({ request }) =>
        withUser(request, "/api/onboarding", async (s) => {
          const body: unknown = await request.json().catch(() => undefined);
          const bot = await chiefOfStaff(s.userId);
          return json(await (await hubStub(s.userId)).applyOnboarding(body, bot.id));
        }),
    },
  },
});
