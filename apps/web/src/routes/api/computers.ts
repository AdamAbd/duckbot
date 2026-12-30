import { createFileRoute } from "@tanstack/react-router";
import { botStub, listBots, forEachBot } from "#/server/bots";
import { ComputerAction, EditComputer, computerRunPath } from "@duckbot/domain";
import { env } from "#/server/env";
import { setAgentEnabled, editComputer, InstaboxError, isKeyRejected } from "@duckbot/harness";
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
      PATCH: ({ request }) =>
        withUser(request, "/api/computers", async (s) => {
          const input = await parseBody(request, EditComputer);
          if (input instanceof Response) return input;
          return (await editComputer(env.DB, s.userId, input))
            ? json({ ok: true })
            : apiError("not_found", "Computer not found");
        }),
      POST: ({ request }) =>
        withUser(request, "/api/computers", async (s) => {
          const input = await parseBody(request, ComputerAction);
          if (input instanceof Response) return input;
          if (input.action === "agent") {
            await setAgentEnabled(env.DB, s.userId, input.id, input.agent, input.enabled);
            return json(await computerService(s.userId).view(false));
          }
          if (input.action === "desktop-folder") {
            if (!(await relayStub(s.userId).setDefaultFolder(input.desktopId, input.folder)))
              return apiError("forbidden", "Allow this folder in Desktop first.");
            return json(await computerService(s.userId).view(false));
          }
          const service = computerService(s.userId, input.account);
          try {
            switch (input.action) {
              case "remove":
                if (!(await service.remove(input.computerId))) return apiError("not_found", "Computer not found");
                await forEachBot(s.userId, (stub) => stub.removeComputer(input.computerId));
                return json(await service.view(false));
              case "folder":
              case "add-folder":
              case "remove-folder":
                return json(
                  await service.editFolder(input, async (id, legacy) => {
                    const bots = await listBots(s.userId);
                    return Promise.all(
                      bots.map(async (bot) => {
                        const stub = await botStub(s.userId, bot.id);
                        const paths = (await stub.listCodingRuns("active")).flatMap((run) => {
                          if (run.executor !== "computer" || run.computerId !== id) return [];
                          const path = computerRunPath(bot.id, run.folder);
                          if (!path) throw new Error("[conflict] Stop the Run of " + bot.name + " first.");
                          return [path];
                        });
                        return {
                          name: bot.name,
                          paths,
                          legacy: legacy ? (await stub.getSettings()).sandboxFolders?.[input.account] : undefined,
                        };
                      }),
                    );
                  }),
                );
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
