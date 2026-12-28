import { fnv1a } from "../memory/vector-index";

/**
 * Names of MCP tools for the Model: `mcp_<prefix>_<tool>`, at most 64 characters. Approvals and
 * the Worked Trace store these names, so the name of a tool must not change or move to another tool.
 */

const MAX_TOOL = 38;

/** The prefix that each server had before #195. Two servers could have the same one. */
function oldPrefix(serverName: string): string {
  return (
    serverName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_|_$/g, "")
      .slice(0, 20) || "server"
  );
}

/** A part of the server ID makes it unique. A new server never gets the prefix of a removed one. */
export function mcpToolPrefix(server: { id: string; name: string }): string {
  const id = server.id.replace(/^mcp_/, "").replace(/[^a-z0-9]/gi, "");
  return `${oldPrefix(server.name).slice(0, 12)}_${id.slice(0, 8)}`;
}

/**
 * Prefixes for servers from before #195. A server keeps its old prefix, so its open Approvals stay
 * correct. When the old names of two servers can be the same, no one can tell which server an
 * Approval was for. Then each of them gets a new prefix, and the old Approval runs nothing.
 */
export function prefixesOfOldServers(servers: ReadonlyArray<{ id: string; name: string }>): Map<string, string> {
  return new Map(
    servers.map((server) => {
      const own = oldPrefix(server.name);
      const shared = servers.some((other) => {
        const p = oldPrefix(other.name);
        return other.id !== server.id && (p === own || p.startsWith(`${own}_`) || own.startsWith(`${p}_`));
      });
      return [server.id, shared ? mcpToolPrefix(server) : own];
    }),
  );
}

/**
 * Name of each tool of one server. `tools` must be the full list, also the tools that are not
 * confirmed: the User must not change the name of one tool when they confirm another one.
 */
export function mcpToolNames(prefix: string, tools: ReadonlyArray<string>): Map<string, string> {
  const short = (tool: string) => tool.replace(/[^A-Za-z0-9_-]+/g, "_").slice(0, MAX_TOOL);
  const unique = [...new Set(tools)];
  const count = new Map<string, number>();
  for (const tool of unique) count.set(short(tool), (count.get(short(tool)) ?? 0) + 1);
  return new Map(
    unique.map((tool) => {
      const hash = fnv1a(tool).toString(16).padStart(8, "0");
      const part = count.get(short(tool)) === 1 ? short(tool) : `${short(tool).slice(0, MAX_TOOL - 9)}_${hash}`;
      return [tool, `mcp_${prefix}_${part}`];
    }),
  );
}
