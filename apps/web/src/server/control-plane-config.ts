import { env } from "./env";

/**
 * MCP Control Plane (M7) identifiers. Tokens are bound to one canonical resource URL, so it comes
 * from configuration, never from the request: `BETTER_AUTH_URL` (production), else `PUBLIC_URL`
 * (development and E2E), else `http://localhost:3000`.
 */
export function publicOrigin(): string {
  return (env.BETTER_AUTH_URL || env.PUBLIC_URL || "http://localhost:3000").replace(/\/$/, "");
}

/** Protected resource identifier (RFC 8707 / RFC 9728): the MCP endpoint. */
export function controlPlaneResource(): string {
  return `${publicOrigin()}/mcp`;
}

/** Authorization server issuer (Better Auth base path). */
export function controlPlaneIssuer(): string {
  return `${publicOrigin()}/api/auth`;
}
