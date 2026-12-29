import { DesktopExchangeInput } from "@duckbot/data";
import { createFileRoute } from "@tanstack/react-router";
import { desktopExchange } from "#/server/desktop-auth";
import { parseBody, preflight } from "#/server/http";

export const Route = createFileRoute("/api/auth/desktop/exchange")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      POST: async ({ request }) => {
        const input = await parseBody(request, DesktopExchangeInput);
        if (input instanceof Response) return input;
        return desktopExchange(input.code, request.headers);
      },
    },
  },
});
