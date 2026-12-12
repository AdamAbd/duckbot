import { createFileRoute } from "@tanstack/react-router";
import { json } from "#/server/http";

export const Route = createFileRoute("/api/health")({
  server: { handlers: { GET: () => json({ ok: true, version: "0.0.0" }) } },
});
