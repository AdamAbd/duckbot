import { createMcpProtectedRequestHandler } from "@better-auth/mcp";
import { getLocalJwksSource } from "@better-auth/oauth-provider/internal";
import {
  assertControlPlaneTool,
  CONTROL_PLANE_NEVER,
  CONTROL_PLANE_SCOPES,
  parseScopes,
  SCOPE_LABELS,
  TaskStatus,
  toolAllowed,
  visibleTools,
  type ConsentInfo,
  type ControlPlaneClient,
  type LeaseHolder,
  type TaskView,
} from "@duckbot/domain";
import { errorFields, logEvent, RPC_ERROR } from "@duckbot/harness";
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { isAPIError } from "better-auth/api";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { consentedClient, rememberConsent, removeAgentAccess } from "./agent-access";
import { auth, getSession } from "./auth";
import { botStub, findBot, listBots } from "./bots";
import { controlPlaneIssuer, controlPlaneResource } from "./control-plane-config";
import { db, schema } from "./db";
import { channelStub, findChannel, listChannels } from "./surfaces";
import { taskBoard } from "./tasks";

/**
 * MCP Control Plane (M7): Duck Bot as an MCP server for external Coding Agents.
 *
 * - Transport: MCP Streamable HTTP at `POST /mcp` (`@modelcontextprotocol/server` v2,
 *   `createMcpHandler`). 2026-07-28 clients and stateless 2025-era clients both work.
 * - Auth: OAuth 2.1 bearer JWT from Better Auth `mcp()` (PKCE, consent), verified by
 *   `createMcpProtectedRequestHandler` (signature, issuer, audience = this resource, expiry). The User must still
 *   have a consent row for the client, so `Remove` in Settings cuts access at once.
 * - Scopes: each tool needs exactly one scope (`CONTROL_PLANE_TOOLS`). An agent sees and can call
 *   only the tools of its granted scopes; every call checks again.
 * - Bounds: no tool resolves Approvals, reads Vault Secrets, changes Policy, or deletes Bots or
 *   Memory. Bots still work under their own Policy and Run budget.
 * - Logs: tool name and outcome only, never arguments or Task text.
 */

export interface AgentContext {
  userId: string;
  clientId: string;
  agentName: string;
  scopes: ReadonlySet<string>;
}

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, Mcp-Protocol-Version, Mcp-Session-Id, Last-Event-ID",
  "Access-Control-Expose-Headers": "WWW-Authenticate, Mcp-Session-Id, Mcp-Protocol-Version",
  "Access-Control-Max-Age": "86400",
};

function withCors(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [k, v] of Object.entries(CORS)) headers.set(k, v);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

/** Paths the Worker entry sends here: the MCP endpoint and the OAuth discovery documents. */
export const CONTROL_PLANE_PATTERN =
  /^\/(mcp|\.well-known\/(oauth-protected-resource|oauth-authorization-server|openid-configuration)(\/.*)?)$/;

export async function handleControlPlane(request: Request): Promise<Response> {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  const { pathname } = new URL(request.url);
  if (pathname.startsWith("/.well-known/")) return withCors(await auth.handler(request));
  return withCors(await protectedMcp(request));
}

/**
 * Verify the bearer JWT (signature with the in-process JWKS, issuer, audience = this resource,
 * expiry, `azp`), then serve MCP. `requireMcpAuth` needs a fixed Better Auth `baseURL`; Duck Bot
 * infers it per request in dev, so the explicit handler gets the issuer and resource from config.
 */
async function protectedMcp(request: Request): Promise<Response> {
  const keys = getLocalJwksSource(
    // Same Better Auth instance; the internal entry types it against its own copy of the package.
    (await auth.$context) as unknown as Parameters<typeof getLocalJwksSource>[0],
    request,
  );
  const options = {
    issuer: controlPlaneIssuer(),
    audience: controlPlaneResource(),
    jwtVerifyOptions: { requiredClaims: ["azp"] },
    challengeScopes: CONTROL_PLANE_SCOPES,
    // In-process key read: no self-fetch from the Worker. The public type omits it; the handler reads it.
    ...keys,
  };
  return createMcpProtectedRequestHandler(options, serveMcp)(request);
}

async function serveMcp(request: Request, claims: Record<string, unknown>): Promise<Response> {
  const userId = typeof claims.sub === "string" ? claims.sub : "";
  const clientId =
    typeof claims["azp"] === "string"
      ? claims["azp"]
      : typeof claims["client_id"] === "string"
        ? claims["client_id"]
        : "";
  const issuedAt = typeof claims["iat"] === "number" ? claims["iat"] : 0;
  const client = userId && clientId ? await consentedClient(userId, clientId, issuedAt) : null;
  if (!client) {
    return Response.json(
      { jsonrpc: "2.0", error: { code: -32001, message: "Access was removed. Connect the agent again." }, id: null },
      { status: 401, headers: { "WWW-Authenticate": 'Bearer error="invalid_token"' } },
    );
  }
  const context: AgentContext = {
    userId,
    clientId,
    agentName: agentDisplayName(client.name),
    scopes: parseScopes(claims["scope"]),
  };
  const handler = createMcpHandler(() => controlPlaneServer(context), { legacy: "stateless" });
  const token = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  return handler.fetch(request, {
    authInfo: {
      token,
      clientId,
      scopes: [...context.scopes],
      ...(typeof claims.exp === "number" ? { expiresAt: claims.exp } : {}),
    },
  });
}

/** Client names come from Dynamic Client Registration (untrusted): short plain text only. */
export function agentDisplayName(name: string | null | undefined): string {
  const clean = (name ?? "")
    .replace(/[^\p{L}\p{N} ._()-]/gu, "")
    .trim()
    .slice(0, 60);
  return clean || "A coding agent";
}

// ------------------------------------------------------------------ tools

type ToolResult = { content: Array<{ type: "text"; text: string }>; isError?: boolean };

function ok(value: unknown): ToolResult {
  return { content: [{ type: "text", text: JSON.stringify(value) }] };
}

function refused(message: string): ToolResult {
  return { content: [{ type: "text", text: message }], isError: true };
}

/** A Task as agents see it: plain fields, no internal origin data. */
function taskOut(t: TaskView, bots: Map<string, string>) {
  return {
    id: t.id,
    title: t.title,
    status: t.status,
    bot: bots.get(t.assignedBotId) ?? null,
    labels: t.labels,
    dependsOn: t.dependsOn,
    detail: t.detailLine,
    notes: t.notes,
    link: t.link,
    thread: t.thread ? { channel: t.thread.channelSlug, threadId: t.thread.threadId } : null,
    lease: t.lease
      ? { holder: t.lease.holderName || t.lease.botId, kind: t.lease.holderKind, expiresAt: t.lease.expiresAt }
      : null,
    updatedAt: t.updatedAt,
  };
}

const TaskId = z.string().min(1).max(128).describe("Task id, for example task_…");

/**
 * One MCP server per request, with only the tools the token's scopes allow. Exported for tests.
 */
export function controlPlaneServer(ctx: AgentContext): McpServer {
  const server = new McpServer({ name: "duckbot-control-plane", version: "1.0.0" });
  const holder: LeaseHolder = { kind: "agent", id: ctx.clientId, name: ctx.agentName };
  const board = taskBoard(ctx.userId);
  const botNames = async () => new Map((await listBots(ctx.userId)).map((b) => [b.id, b.slug]));
  const visible = new Set(visibleTools(ctx.scopes).map((t) => t.name));

  const tool = <S extends z.ZodObject>(
    name: string,
    inputSchema: S,
    run: (input: z.infer<S>) => Promise<ToolResult>,
  ): void => {
    assertControlPlaneTool(name);
    if (!visible.has(name)) return;
    const spec = visibleTools(ctx.scopes).find((t) => t.name === name)!;
    const config = {
      description: spec.description,
      inputSchema: inputSchema as z.ZodObject,
      annotations: { readOnlyHint: spec.readOnly, destructiveHint: false, openWorldHint: false },
    };
    server.registerTool(name, config, async (input) => {
      if (!toolAllowed(name, ctx.scopes)) return refused("This agent has no access to that tool.");
      try {
        const result = await run(input as z.infer<S>);
        logEvent("info", "mcp.tool", { tool: name, outcome: result.isError ? "refused" : "ok" });
        return result;
      } catch (error) {
        const match = error instanceof Error ? RPC_ERROR.exec(error.message) : null;
        if (match) {
          logEvent("info", "mcp.tool", { tool: name, outcome: match[1] });
          return refused(match[2] ?? "Request failed");
        }
        if ((error as Error)?.name === "ZodError") return refused("Invalid input");
        logEvent("warn", "mcp.tool_failed", { tool: name, ...errorFields(error) });
        return refused("Something went wrong");
      }
    });
  };

  tool(
    "list_tasks",
    z.object({
      bot: z.string().max(80).optional().describe("Bot slug"),
      status: TaskStatus.optional(),
      label: z.string().max(40).optional(),
    }),
    async (input) => {
      const names = await botNames();
      const tasks = await board.list({ bot: input.bot, status: input.status, label: input.label });
      return ok(tasks.slice(0, 200).map((t) => taskOut(t, names)));
    },
  );

  tool("get_task", z.object({ taskId: TaskId }), async ({ taskId }) =>
    ok(taskOut((await board.find(taskId)).task, await botNames())),
  );

  tool(
    "claim_task",
    z.object({ taskId: TaskId, minutes: z.number().int().min(1).max(240).optional() }),
    async ({ taskId, minutes }) =>
      ok(taskOut(await board.claim(taskId, holder, minutes ? minutes * 60_000 : undefined), await botNames())),
  );

  tool(
    "update_task",
    z.object({
      taskId: TaskId,
      status: TaskStatus.optional(),
      detail: z.string().max(120).optional().describe("Short line, for example 'PR #42'"),
      notes: z.string().max(4000).optional(),
      link: z.url().optional().describe("Pull request or other https link"),
    }),
    async ({ taskId, ...patch }) => {
      if (patch.link && !patch.link.startsWith("https://")) return refused("Links must use https.");
      return ok(taskOut(await board.update(taskId, patch, holder), await botNames()));
    },
  );

  tool("release_task", z.object({ taskId: TaskId }), async ({ taskId }) =>
    ok(taskOut(await board.release(taskId, holder), await botNames())),
  );

  tool("list_channels", z.object({}), async () =>
    ok(
      (await listChannels(ctx.userId))
        .filter((c) => !c.archived)
        .map((c) => ({ slug: c.slug, name: c.name, description: c.description })),
    ),
  );

  tool(
    "post_to_channel",
    z.object({
      channel: z.string().min(1).max(64).describe("Channel slug without #"),
      markdown: z.string().trim().min(1).max(20_000),
      threadId: z.string().max(128).optional().describe("Reply in this Thread; leave empty for a new Thread"),
    }),
    async ({ channel, markdown, threadId }) => {
      const view = await findChannel(ctx.userId, channel.replace(/^#/, ""));
      if (view.archived) return refused("This Channel is archived.");
      const stub = await channelStub(ctx.userId, view.id);
      // The agent acts for the User (OAuth); the post names the agent so the User sees who wrote it.
      const text = `From ${ctx.agentName}:\n\n${markdown}`;
      if (threadId) {
        await stub.postReply(threadId, { markdown: text });
        return ok({ channel: view.slug, threadId });
      }
      return ok({ channel: view.slug, ...(await stub.postThread({ markdown: text })) });
    },
  );

  tool("list_bots", z.object({}), async () =>
    ok((await listBots(ctx.userId)).map((b) => ({ slug: b.slug, name: b.name, description: b.description }))),
  );

  tool(
    "message_bot",
    z.object({ bot: z.string().min(1).max(80).describe("Bot slug"), message: z.string().trim().min(1).max(4000) }),
    async ({ bot, message }) => {
      const target = await findBot(ctx.userId, bot).catch(() => null);
      if (!target) return refused("No Bot with that slug.");
      const result = await (await botStub(ctx.userId, target.id)).agentMessage({ from: ctx.agentName, text: message });
      if (result.status === "paused") return refused(`${target.name} is paused.`);
      if (result.status === "run-limit") return refused(`${target.name} reached its daily Run limit.`);
      return ok({ status: "started", note: `${target.name} works on it. The answer appears in Duck Bot.` });
    },
  );

  return server;
}

// ------------------------------------------------------- consent and agents

/** Consent screen data. The scopes come from the signed query the page received. */
export async function consentInfo(clientId: string, scope: string | undefined): Promise<ConsentInfo | null> {
  const client = await db
    .select({ clientId: schema.oauthClient.clientId, name: schema.oauthClient.name, uri: schema.oauthClient.uri })
    .from(schema.oauthClient)
    .where(eq(schema.oauthClient.clientId, clientId))
    .get();
  if (!client) return null;
  const requested = [...parseScopes(scope ?? "")].filter((s) => SCOPE_LABELS[s]);
  return {
    clientId: client.clientId,
    name: agentDisplayName(client.name),
    uri: client.uri && /^https?:\/\//.test(client.uri) ? client.uri : null,
    scopes: requested.map((s) => ({ scope: s, label: SCOPE_LABELS[s]! })),
    never: CONTROL_PLANE_NEVER,
  };
}

/**
 * Allow or deny on the consent screen (Better Auth `oauth2/consent` with the signed query). Better Auth sends the answer
 * only to an address that the agent registered. `url` is null: Deny, and there is no such address.
 */
export async function decideConsent(
  userId: string,
  headers: Headers,
  input: { accept: boolean; oauthQuery: string; scope?: string },
): Promise<{ url: string | null }> {
  // The User can narrow the scopes; Better Auth refuses scopes that the agent did not request.
  const scope = input.scope ? [...parseScopes(input.scope)].join(" ") : undefined;
  const query = new URLSearchParams(input.oauthQuery);
  const undo = input.accept ? await rememberConsent(userId, query.get("client_id") ?? "") : null;
  let url: string | undefined;
  let ended = false;
  try {
    const result = (await auth.api.oauth2Consent({
      headers,
      body: { accept: input.accept, oauth_query: input.oauthQuery, ...(scope ? { scope } : {}) },
    })) as { url?: string };
    url = result?.url;
    // A password reset can end the session after Better Auth examined it, and before Better Auth saved the consent.
    ended = input.accept && !(await getSession(headers, false));
  } catch (error) {
    // The signature is wrong or too old, or the request is not valid.
    if (!isAPIError(error) || error.statusCode >= 500) {
      await undo?.();
      throw error;
    }
  }
  const answersAgent = !!url && sameAddress(url, query.get("redirect_uri"));
  if (undo && (ended || !(answersAgent && new URL(url!).searchParams.has("code")))) await undo();
  if (url && !input.accept) return { url: answersAgent ? url : null };
  // An error page of the server, for example because the agent changed its address.
  const failed = ended || !url || (!answersAgent && new URL(url, "http://localhost").searchParams.has("error"));
  if (failed) throw new Error("[bad_request] This link has expired. Start again from the agent.");
  return { url: url! };
}

/** The same address, without the query that has the answer. */
function sameAddress(url: string, registered: string | null): boolean {
  if (!registered || !URL.canParse(url) || !URL.canParse(registered)) return false;
  const [a, b] = [new URL(url), new URL(registered)];
  return a.protocol === b.protocol && a.host === b.host && a.pathname === b.pathname;
}

function jsonList(value: string | null): string[] {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((s): s is string => typeof s === "string") : [];
  } catch {
    return value.split(/\s+/).filter(Boolean);
  }
}

export async function listAgents(userId: string): Promise<ControlPlaneClient[]> {
  const rows = await db
    .select({
      clientId: schema.oauthConsent.clientId,
      scopes: schema.oauthConsent.scopes,
      createdAt: schema.oauthConsent.createdAt,
      name: schema.oauthClient.name,
    })
    .from(schema.oauthConsent)
    .innerJoin(schema.oauthClient, eq(schema.oauthClient.clientId, schema.oauthConsent.clientId))
    .where(eq(schema.oauthConsent.userId, userId))
    .all();
  return rows.map((r) => ({
    clientId: r.clientId,
    name: agentDisplayName(r.name),
    scopes: jsonList(r.scopes),
    connectedAt: (r.createdAt ?? new Date(0)).toISOString(),
  }));
}

/** Remove an agent: it gets no new token, and `/mcp` refuses its access tokens at once. */
export async function revokeAgent(userId: string, clientId: string): Promise<void> {
  if (!(await removeAgentAccess(userId, clientId))) throw new Error("[not_found] Agent not found");
  logEvent("info", "mcp.agent_revoked", { userId });
}
