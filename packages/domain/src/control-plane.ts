import { z } from "zod";

/**
 * MCP Control Plane (Phase 2, M7): Duck Bot as an authenticated MCP server (OAuth 2.1) for
 * external Coding Agents. An agent can query and update Tasks, post to Channels, and message
 * Bots, each only inside the scopes the User granted on the consent screen.
 *
 * The Control Plane must never resolve Approvals, read Vault Secrets, change Policy, or delete
 * Bots or Memory. No tool exists for those actions, and `assertControlPlaneTool` refuses any tool
 * name that looks like one (a test checks every registered tool).
 */

/** OAuth scopes of the Control Plane. `offline_access` lets the agent refresh its token. */
export const CONTROL_PLANE_SCOPES = ["tasks:read", "tasks:write", "channels:post", "bots:message"] as const;
export const ControlPlaneScope = z.enum(CONTROL_PLANE_SCOPES);
export type ControlPlaneScope = z.infer<typeof ControlPlaneScope>;

export const OFFLINE_ACCESS_SCOPE = "offline_access";

/** Every scope the authorization server accepts (Control Plane scopes plus refresh). */
export const CONTROL_PLANE_OAUTH_SCOPES: string[] = [...CONTROL_PLANE_SCOPES, OFFLINE_ACCESS_SCOPE];

/** Consent screen lines, one per scope. Short and plain. */
export const SCOPE_LABELS: Record<string, string> = {
  "tasks:read": "See your Tasks",
  "tasks:write": "Claim, update, and release Tasks",
  "channels:post": "Post in your Channels",
  "bots:message": "Send messages to your Bots",
  [OFFLINE_ACCESS_SCOPE]: "Stay connected until you remove it",
};

/** The consent screen always shows this line. */
export const CONTROL_PLANE_NEVER =
  "It can never approve actions, read Secrets, change Policy, or delete Bots or Memory.";

export interface ControlPlaneToolSpec {
  name: string;
  scope: ControlPlaneScope;
  /** True when the tool changes nothing. */
  readOnly: boolean;
  description: string;
}

/** The complete Control Plane tool list. Each tool needs exactly one scope. */
export const CONTROL_PLANE_TOOLS: ReadonlyArray<ControlPlaneToolSpec> = [
  {
    name: "list_tasks",
    scope: "tasks:read",
    readOnly: true,
    description: "List the User's Tasks of all Bots. Filter by bot slug, status, or label.",
  },
  {
    name: "get_task",
    scope: "tasks:read",
    readOnly: true,
    description: "Get one Task with its Lease, dependencies, labels, and linked Channel Thread.",
  },
  {
    name: "claim_task",
    scope: "tasks:write",
    readOnly: false,
    description:
      "Claim a Task: it moves to in_progress and you hold a Lease (default 30 minutes, at most 240). Claim again to renew. Fails when another worker holds it.",
  },
  {
    name: "update_task",
    scope: "tasks:write",
    readOnly: false,
    description:
      "Change a Task you may work on: status (todo, in_progress, blocked, done), detail line, notes, or a pull request link. Moving to done or todo ends your Lease.",
  },
  {
    name: "release_task",
    scope: "tasks:write",
    readOnly: false,
    description: "Release your Lease on a Task. It returns to todo.",
  },
  {
    name: "list_channels",
    scope: "channels:post",
    readOnly: true,
    description: "List the User's Channels (slug, name, description).",
  },
  {
    name: "post_to_channel",
    scope: "channels:post",
    readOnly: false,
    description: "Post Markdown in a Channel: a new Thread, or a reply when threadId is set.",
  },
  {
    name: "list_bots",
    scope: "bots:message",
    readOnly: true,
    description: "List the User's Bots (slug, name, what they do).",
  },
  {
    name: "message_bot",
    scope: "bots:message",
    readOnly: false,
    description:
      "Send a message to a Bot. The Bot works on it in the background under its own Policy and budget; its answer appears in Duck Bot.",
  },
];

/** Tool names the Control Plane must never expose (Approvals, Vault, Policy, deletes). */
const FORBIDDEN_TOOL = /approv|secret|vault|policy|delete|remove|forget|destroy|credential/i;

export function assertControlPlaneTool(name: string): void {
  if (FORBIDDEN_TOOL.test(name)) throw new Error(`The MCP Control Plane cannot expose ${name}`);
}

/** Parse the space-separated `scope` claim of an access token. */
export function parseScopes(scope: unknown): Set<string> {
  if (Array.isArray(scope)) return new Set(scope.filter((s): s is string => typeof s === "string"));
  if (typeof scope !== "string") return new Set();
  return new Set(scope.split(/\s+/).filter(Boolean));
}

/** True when the granted scopes allow `tool`. Unknown tools are never allowed. */
export function toolAllowed(tool: string, granted: ReadonlySet<string>): boolean {
  const spec = CONTROL_PLANE_TOOLS.find((t) => t.name === tool);
  return !!spec && granted.has(spec.scope);
}

/** The tools an agent with `granted` scopes sees in `tools/list`. */
export function visibleTools(granted: ReadonlySet<string>): ControlPlaneToolSpec[] {
  return CONTROL_PLANE_TOOLS.filter((t) => granted.has(t.scope));
}

/** An agent (OAuth client) that has access, for Settings `Account` → `Agents with access`. */
export const ControlPlaneClient = z.object({
  clientId: z.string(),
  name: z.string(),
  scopes: z.array(z.string()),
  connectedAt: z.string(),
});
export type ControlPlaneClient = z.infer<typeof ControlPlaneClient>;

/** Consent screen data for one OAuth client. */
export const ConsentInfo = z.object({
  clientId: z.string(),
  name: z.string(),
  uri: z.string().nullable(),
  scopes: z.array(z.object({ scope: z.string(), label: z.string() })),
  never: z.string(),
});
export type ConsentInfo = z.infer<typeof ConsentInfo>;

export const ConsentDecision = z.object({
  accept: z.boolean(),
  /** The signed query of the consent page (Better Auth `oauth_query`). */
  oauthQuery: z.string().min(1).max(8000),
  /** The scopes the User allows, space-separated. Empty means all requested scopes. */
  scope: z.string().max(500).optional(),
});
export type ConsentDecision = z.infer<typeof ConsentDecision>;

/** Where the browser goes with the answer. Null: Deny, and the agent has no safe address. */
export const ConsentResult = z.object({ url: z.string().nullable() });
export type ConsentResult = z.infer<typeof ConsentResult>;
