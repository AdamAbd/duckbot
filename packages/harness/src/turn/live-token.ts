import { realtimeToken } from "@tanstack/ai";
import { z } from "zod";
import type { Access, Endpoint } from "./speech";

// The built-in token adapter reads a process key. This adapter uses the User's Vault and the restricted fetch.
export async function liveToken(endpoint: Endpoint, access: Access, signal: AbortSignal) {
  const { model } = endpoint;
  const { token, expiresAt } = await realtimeToken({
    abortSignal: signal,
    adapter: {
      provider: "openai",
      async generateToken() {
        const res = await access.fetch(`${endpoint.baseURL}/realtime/client_secrets`, {
          method: "POST",
          redirect: "manual",
          signal,
          headers: {
            ...endpoint.headers,
            authorization: `Bearer ${access.apiKey}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            expires_after: { anchor: "created_at", seconds: 300 },
            session: { type: "realtime", model },
          }),
        });
        if (!res.ok) throw new Error("Token refused");
        const data = z
          .object({ value: z.string().startsWith("ek_"), expires_at: z.number().int() })
          .parse(await res.json());
        const expiresAt = data.expires_at * 1000;
        if (data.value.includes(access.apiKey) || expiresAt <= Date.now() || expiresAt > Date.now() + 310000)
          throw new Error("Invalid token");
        return { provider: "openai", token: data.value, expiresAt, config: { model } };
      },
    },
  });
  return { token, expiresAt, model };
}
