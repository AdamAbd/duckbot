import { SuggestionsQuery } from "@duckbot/data";
import { allowsSkillVersion, type ComposerSuggestion } from "@duckbot/domain";
import { createFileRoute } from "@tanstack/react-router";
import { and, eq, isNull } from "drizzle-orm";
import { appSuggestions } from "#/server/app-suggestions";
import { botBySlug, hubStub } from "#/server/bots";
import { db, schema } from "#/server/db";
import { json, parseQuery, preflight, withUser } from "#/server/http";

const LIMIT = 20;

export const Route = createFileRoute("/api/bots/$bot/suggestions")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: ({ request, params }) =>
        withUser(request, "/api/bots/:bot/suggestions", async (s) => {
          const query = parseQuery(request, SuggestionsQuery);
          if (query instanceof Response) return query;
          const { stub } = await botBySlug(s.userId, params.bot);
          const settings = await stub.getSettings();
          let items: ComposerSuggestion[];
          if (query.trigger === "@") {
            // M5: other Bots first (`@Research Bot`), then Apps.
            const bots = await db
              .select()
              .from(schema.bots)
              .where(and(eq(schema.bots.userId, s.userId), isNull(schema.bots.deletingAt)))
              .all();
            const botItems: ComposerSuggestion[] = bots
              .filter((b) => b.slug !== params.bot)
              .map((b) => ({
                kind: "bot",
                id: b.slug,
                label: b.name,
                description: b.description,
                available: b.status === "active",
                character: b.character,
              }));
            const hub = await hubStub(s.userId);
            const apps = await Promise.all([hub.appCatalog(), hub.listApps(), hub.listCustomMcpServers()])
              .then(([catalog, connections, servers]) => appSuggestions({ catalog, connections, servers }, settings))
              .catch(() => []);
            items = [...botItems, ...apps];
          } else {
            const skills = await db.select().from(schema.skills).where(eq(schema.skills.userId, s.userId)).all();
            items = skills
              .filter((k) => allowsSkillVersion(settings, k))
              .map((k) => ({ kind: "skill", id: k.slug, label: k.name, description: k.description, available: true }));
          }
          const q = query.q?.toLowerCase().trim();
          const filtered = q ? items.filter((i) => i.id.includes(q) || i.label.toLowerCase().includes(q)) : items;
          return json(filtered.slice(0, LIMIT));
        }),
    },
  },
});
