import { createFileRoute } from "@tanstack/react-router";
import { ComputerAction } from "@duckbot/domain";
import { InstaboxError, isKeyRejected } from "@duckbot/harness";
import { computerService, computersView, relayStub } from "#/server/desktops";
import { apiError, json, parseBody, preflight, withUser } from "#/server/http";

/** Settings > Computers: Desktops and the Computer (Instabox, BYOK). */
export const Route = createFileRoute("/api/computers")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request }) =>
        withUser(request, "/api/computers", async (s) => {
          const refresh = new URL(request.url).searchParams.get("refresh") === "1";
          return json(await computersView(s.userId, refresh));
        }),
      POST: ({ request }) =>
        withUser(request, "/api/computers", async (s) => {
          const input = await parseBody(request, ComputerAction);
          if (input instanceof Response) return input;
          if (input.action === "desktop-folder") {
            if (!(await relayStub(s.userId).setDefaultFolder(input.desktopId, input.folder)))
              return apiError("forbidden", "Allow this folder in Desktop first.");
            return json(await computerService(s.userId).view(false));
          }
          const service = computerService(s.userId, input.account);
          try {
            switch (input.action) {
              case "folder":
                return json(await service.setFolder(input.folder));
              case "attach":
                return json(await service.attach(input.machine));
              case "create":
                return json(await service.create());
              case "wake":
                return json(await service.wake());
              case "pause":
                return json(await service.pause());
              case "detect":
                return json(await service.detect(input.wake));
            }
          } catch (error) {
            if (error instanceof InstaboxError) {
              if (error.code === "quota_exceeded")
                return apiError(
                  "conflict",
                  "Computer limit reached. Link an existing Computer or check your Instabox plan.",
                  { reason: "quota_reached" },
                );
              if (error.status === 404) return apiError("conflict", "Computer not found. Check the name or ID.");
              if (isKeyRejected(error))
                return apiError("forbidden", "Instabox did not accept your API key", { reason: "key_rejected" });
              if (error.status === 429) return apiError("rate_limited", "Instabox is busy. Try again soon.");
              return apiError("conflict", "Instabox could not do this right now");
            }
            throw error;
          }
        }),
    },
  },
});
