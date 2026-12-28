import { fnv1a } from "../text-hash";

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
 * Name of one tool. It depends on this tool only, so another tool of the server never changes it or
 * gets it. A name that must become shorter or lose a character gets a hash of the full name.
 */
export function mcpToolName(prefix: string, tool: string): string {
  const short = tool.replace(/[^A-Za-z0-9_-]+/g, "_").slice(0, MAX_TOOL);
  const hash = () => fnv1a(tool).toString(16).padStart(8, "0");
  return `mcp_${prefix}_${short === tool ? short : `${short.slice(0, MAX_TOOL - 9)}_${hash()}`}`;
}
