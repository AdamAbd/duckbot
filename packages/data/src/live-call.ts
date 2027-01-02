import type { RealtimeAdapter } from "@tanstack/ai";
import { openaiRealtime } from "@tanstack/ai-openai";
import type { ApiClient } from "./client";

// The default client dispatches execute(input) without the vendor call ID. Keep that ID
// at the connection boundary. Only BotAgent can run a tool or answer with its result.
export function liveAdapter(api: ApiClient, bot: string, onWaiting: (waiting: boolean) => void): RealtimeAdapter {
  const adapter = openaiRealtime({ connectionMode: "webrtc", debug: false });
  return {
    ...adapter,
    async connect(token, tools, options) {
      const connection = await adapter.connect(token, tools, options);
      const pending = new Set<string>();
      let closed = false;
      let waiting = false;
      const off = connection.on("tool_call", ({ toolCallId: id, toolName: name, input }) => {
        if (closed || pending.has(id)) return;
        if (pending.size || !input || typeof input !== "object" || Array.isArray(input)) {
          connection.sendToolResult(id, "Unavailable. Do not retry.");
          return;
        }
        pending.add(id);
        void (async () => {
          try {
            let state = await api.liveAction(bot, { id, name, args: input as Record<string, unknown> });
            while (!closed && state.result === undefined) {
              if (state.waiting && !waiting) {
                waiting = true;
                onWaiting(true);
                connection.sendText(
                  "Say that the User must tap Approve or Deny on the screen. Wait for the tool result.",
                );
              }
              await new Promise((resolve) => setTimeout(resolve, 600));
              if (closed) return;
              state = await api.liveAction(bot, { id });
            }
            if (!closed) connection.sendToolResult(id, state.result ?? "Action stopped.");
          } catch {
            if (!closed) {
              void api.liveAction(bot, { id, stop: true }).catch(() => {});
              connection.sendToolResult(id, "Action interrupted. Do not retry.");
            }
          } finally {
            pending.delete(id);
            waiting = false;
            if (!closed) onWaiting(false);
          }
        })();
      });
      return {
        ...connection,
        on: (event, handler) => (event === "tool_call" ? () => {} : connection.on(event, handler)),
        updateSession: (config) => connection.updateSession({ ...config, tools: token.config.tools }),
        disconnect: async () => {
          closed = true;
          off();
          for (const id of pending) void api.liveAction(bot, { id, stop: true }).catch(() => {});
          await connection.disconnect();
        },
      };
    },
  };
}
