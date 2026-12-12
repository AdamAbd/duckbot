import { createFileRoute } from "@tanstack/react-router";
import { CodingAgent, DEFAULT_VENDOR_POLICIES, vendorPolicyKvKey } from "@duckbot/domain";
import { z } from "zod";
import { env } from "#/server/env";
import { apiError, json, parseBody, preflight, withUser } from "#/server/http";

/**
 * Dev/E2E only: set the KV vendor policy flag (`vendor-policy:<agent>`). Production changes the
 * KV key with `cf` (no deploy). Answers 404 unless the Echo Model is on (never in production).
 */
const Input = z.object({ blocked: z.boolean() });

export const Route = createFileRoute("/api/dev/vendor-policy/$agent")({
  server: {
    handlers: {
      OPTIONS: () => preflight(),
      PUT: ({ request, params }) =>
        withUser(request, "/api/dev/vendor-policy/:agent", async () => {
          if (env.ENVIRONMENT === "production" || env.ECHO_MODEL !== "on") return apiError("not_found", "Not found");
          const agent = CodingAgent.safeParse(params.agent);
          if (!agent.success) return apiError("not_found", "Not found");
          const input = await parseBody(request, Input);
          if (input instanceof Response) return input;
          const policy = { ...DEFAULT_VENDOR_POLICIES[agent.data], blocked: input.blocked };
          await env.KV.put(vendorPolicyKvKey(agent.data), JSON.stringify(policy));
          return json({ ok: true });
        }),
    },
  },
});
