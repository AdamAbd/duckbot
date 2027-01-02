/**
 * @duckbot/data — the API contract (HTTP routes + WebSocket frames to `BotAgent`), a
 * platform-neutral client, TanStack Query hooks, live chat state, and the Platform seam.
 * See README.md.
 */
export * from "./client";
export * from "./contract";
export * from "./genui";
export * from "./live";
export * from "./notification-actions";
export * from "./platform";
export { queryKeys } from "./query-keys";
export * from "./queries";
export * from "./ws";
export { createQueryClient } from "./query-client";
export * from "./sidebar-options";
export * from "./chat-options";
export { saveChatReactions } from "./history";
export * from "./server";
export * from "./settings-options";
