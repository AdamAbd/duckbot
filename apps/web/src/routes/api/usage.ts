import { UsageQuery } from "@duckbot/data";
import { localDayKey, type UsageView } from "@duckbot/domain";
import { createFileRoute } from "@tanstack/react-router";
import { forEachBot, hubStub } from "#/server/bots";
import { json, parseQuery, preflight, withUser } from "#/server/http";

const DAY_MS = 86_400_000;

/** Usage (ADR 0009). Part 1 from our own call records; Part 2 only from Desktop snapshots (M3). */
export const Route = createFileRoute("/api/usage")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request }) =>
        withUser(request, "/api/usage", async (s) => {
          const query = parseQuery(request, UsageQuery);
          if (query instanceof Response) return query;
          const hub = await hubStub(s.userId);
          const timezone = await hub.getTimezone();
          const now = Date.now();
          const days = [
            ...new Set(Array.from({ length: query.days ?? 7 }, (_, i) => localDayKey(now - i * DAY_MS, timezone))),
          ];
          const [rows, snapshots] = await Promise.all([
            forEachBot(s.userId, (stub) => stub.usage(days)),
            hub.codingAgentUsage(),
          ]);
          const view: UsageView = {
            bots: { days, rows: rows.flat() },
            codingAgents: {
              source: "desktop-statusline",
              status: snapshots.length > 0 ? "ok" : "unavailable",
              snapshots,
            },
          };
          return json(view);
        }),
    },
  },
});
