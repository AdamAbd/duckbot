import { McpReturn } from "@duckbot/features";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/mcp/signed-in")({
  ssr: false,
  head: () => ({ meta: [{ title: "App sign-in · Duck Bot" }, { name: "robots", content: "noindex" }] }),
  component: McpReturn,
});
