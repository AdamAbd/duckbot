import { UsageQuery } from "@duckbot/data";
import { usageDays, type UsageView } from "@duckbot/domain";
import { createFileRoute } from "@tanstack/react-router";
import { hubStub } from "#/server/bots";
import { pairedDesktops } from "#/server/desktops";
import { json, parseQuery, preflight, readableBy, withUser } from "#/server/http";
import { botsUsage } from "#/server/usage";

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
          const days = usageDays(Date.now(), query.ring ? 1 : (query.days ?? 7), timezone);
          const [bots, saved, desktops] = await Promise.all([
            query.ring ? hub.ringRuns().then((runs) => ({ rows: [], runs })) : botsUsage(s.userId, days, timezone),
            hub.codingAgentUsage(),
            pairedDesktops(s.userId),
          ]);
          // A removed Desktop sends no new numbers. After a new Pairing, it has a new ID.
          const snapshots = saved.filter((row) => desktops.some((d) => d.id === row.desktopId));
          const view: UsageView = {
            bots: { days, ...bots, rows: readableBy(request, bots.rows) },
            codingAgents: {
              source: "desktop-statusline",
              status: snapshots.length > 0 ? "ok" : "unavailable",
              snapshots,
              desktops,
            },
          };
          return json(view);
        }),
    },
  },
});
