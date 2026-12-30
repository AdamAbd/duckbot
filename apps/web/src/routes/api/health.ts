import { createFileRoute } from "@tanstack/react-router";
import { health } from "#/server/health";
import { json } from "#/server/http";

export const Route = createFileRoute("/api/health")({
  server: { handlers: { GET: async () => json(await health()) } },
});
