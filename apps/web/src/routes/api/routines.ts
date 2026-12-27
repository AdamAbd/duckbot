import { createFileRoute } from "@tanstack/react-router";
import { RoutinesQuery } from "@duckbot/data";
import type { AgendaItem, RoutineView, TriggerView } from "@duckbot/domain";
import { botStub, findBot, listBots } from "#/server/bots";
import { apiError, json, parseQuery, preflight, withUser } from "#/server/http";

export const Route = createFileRoute("/api/routines")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request }) =>
        withUser(request, "/api/routines", async (s) => {
          const query = parseQuery(request, RoutinesQuery);
          if (query instanceof Response) return query;
          const from = query.from ? new Date(query.from) : new Date(Date.now() - 12 * 3_600_000);
          const to = query.to ? new Date(query.to) : new Date(from.getTime() + 7 * 86_400_000);
          if (
            Number.isNaN(from.getTime()) ||
            Number.isNaN(to.getTime()) ||
            to <= from ||
            to.getTime() - from.getTime() > 62 * 86_400_000
          ) {
            return apiError("bad_request", "Invalid date range");
          }
          const bots = query.bot ? [await findBot(s.userId, query.bot)] : await listBots(s.userId);
          const routines: RoutineView[] = [];
          const triggers: TriggerView[] = [];
          const agenda: AgendaItem[] = [];
          await Promise.all(
            bots.map(async (bot) => {
              const stub = await botStub(s.userId, bot.id);
              const [r, t, a] = await Promise.all([
                stub.listRoutines(),
                stub.listTriggers(),
                stub.agenda(from.toISOString(), to.toISOString()),
              ]);
              routines.push(...r);
              triggers.push(...t);
              agenda.push(...a);
            }),
          );
          // The Bots answer in any order.
          routines.sort((x, y) => x.createdAt.localeCompare(y.createdAt));
          triggers.sort((x, y) => x.createdAt.localeCompare(y.createdAt));
          agenda.sort((x, y) => x.at.localeCompare(y.at));
          return json({ routines, triggers, agenda });
        }),
    },
  },
});
