import { GenUiFormSubmission, acceptGenUiForm } from "@duckbot/data";
import { createFileRoute } from "@tanstack/react-router";
import { json, parseBody, preflight, withUser } from "#/server/http";

/**
 * Generative UI (M4): validate a submitted OpenUI form with server Zod before the chat uses it.
 * Signed-in Users only. Nothing is stored; the Surface sends the returned `message` as User input.
 */
export const Route = createFileRoute("/api/genui/forms")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      POST: ({ request }) =>
        withUser(request, "/api/genui/forms", async () => {
          const input = await parseBody(request, GenUiFormSubmission);
          if (input instanceof Response) return input;
          return json(acceptGenUiForm(input));
        }),
    },
  },
});
