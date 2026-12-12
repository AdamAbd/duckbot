import { createFileRoute } from "@tanstack/react-router";
import { desktopProviders } from "#/server/auth";
import { json, preflight } from "#/server/http";

export const Route = createFileRoute("/api/auth/desktop/providers")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      GET: () => json(["google", "github"].filter((provider) => desktopProviders.has(provider))),
    },
  },
});
