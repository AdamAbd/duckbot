import { createFileRoute } from "@tanstack/react-router";
import { mcpClientMetadataDocument } from "#/server/mcp-sign-in";

export const Route = createFileRoute("/api/mcp/client-metadata")({
  server: { handlers: { GET: () => mcpClientMetadataDocument() } },
});
