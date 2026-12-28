import {
  APP_APPROVAL_TOOL,
  classifyAppTool,
  decide,
  appName,
  SecretName,
  type ActionClass,
  type ModelSlot,
  type ModelVendor,
  type Policy,
  type CodingAgent,
  type SecretRequest,
} from "@duckbot/domain";
import { z } from "zod";
import type { AppToolMatch, ComposioSessionConfig } from "../apps/composio";
import type { HarnessTool } from "./types";

/**
 * Built-in tools of every turn: `request_secret`, App tools (Composio BYOK), confirmed custom
 * MCP tools, and the development echo tools. Each tool talks to Vault and Apps through
 * `HubPort` (the User's `UserHub` DO), so Composio and MCP keys never enter the Bot.
 */

/** Read only the active assignment. A failover can change it during a turn. */
export function currentModelTool(
  read: () => { provider: ModelVendor | CodingAgent | "echo"; model: string | null; slot: ModelSlot | null },
): HarnessTool {
  return {
    name: "get_current_model",
    source: "builtin",
    description:
      "Read the active model provider, configured model ID and slot (main, background or backup) for this request. A gateway may use a different underlying model.",
    inputSchema: z.object({}),
    actionClass: "read",
    label: () => "Checking the active model",
    execute: async () => read(),
  };
}

/** The `UserHub` RPC methods the tools use (a fake in unit tests). */
export interface HubPort {
  createSecretRequest(raw: unknown, botId: string): Promise<SecretRequest>;
  findAppTools(query: string, config: ComposioSessionConfig): Promise<AppToolMatch[]>;
  executeAppTool(slug: string, args: Record<string, unknown>, config: ComposioSessionConfig): Promise<unknown>;
  /** After a failed App tool: the sign-in of this App expired. */
  appSignInExpired(toolkit: string): Promise<boolean>;
  callCustomMcpTool(serverId: string, name: string, args: Record<string, unknown>, callId: string): Promise<unknown>;
  /** The Run stopped: end this call. An `AbortSignal` does not go through Durable Object RPC. */
  stopCustomMcpCall(callId: string): Promise<void>;
}

export interface AppClassStore {
  get(slug: string): ActionClass | null;
  put(matches: ReadonlyArray<{ slug: string; toolkit: string; actionClass: ActionClass }>): void;
}

function toolkitOf(slug: string): string {
  return (slug.split("_")[0] ?? "").toLowerCase();
}

// ------------------------------------------------------------------ request_secret

const RequestSecretInput = z.object({
  name: SecretName.describe("UPPER_SNAKE_CASE Secret name, for example STRIPE_API_KEY"),
  purpose: z.string().min(1).max(300).describe("One plain sentence: why the Bot needs it"),
  host: z
    .string()
    .regex(/^[a-z0-9.-]+(?::\d+)?$/)
    .describe("API host that will receive the Secret, for example api.stripe.com"),
  header: z.string().min(1).max(64).default("authorization"),
  scheme: z.string().max(16).default("Bearer "),
});

export function requestSecretTool(hub: HubPort): HarnessTool<z.infer<typeof RequestSecretInput>> {
  return {
    name: "request_secret",
    description:
      "Ask the User for an API key or token through a secure masked card. The value goes straight to Vault; you never see it. Use this instead of asking for keys in chat.",
    source: "builtin",
    inputSchema: RequestSecretInput,
    actionClass: "read",
    label: () => "Asking for a key",
    execute: async (input, ctx) => {
      const request = await hub.createSecretRequest(
        {
          name: input.name,
          kind: "tool",
          vendor: null,
          binding: { host: input.host, header: input.header.toLowerCase(), scheme: input.scheme },
          purpose: input.purpose,
        },
        ctx.botId,
      );
      return {
        status: "requested",
        requestId: request.id,
        note: "The User sees a secure card. Wait for them; never ask for the value in chat.",
      };
    },
  };
}

// ------------------------------------------------------------------------- Apps

const FindAppToolsInput = z.object({
  query: z.string().min(1).max(300).describe("What you want to do, for example 'read unread email'"),
});
const UseAppToolInput = z.object({
  slug: z
    .string()
    .regex(/^[A-Z0-9_]{3,128}$/)
    .describe("Tool slug from find_app_tools"),
  arguments: z.record(z.string(), z.unknown()).default({}),
});

export interface AppToolsOptions {
  /** Connected and enabled App names (or toolkits) shown in `find_app_tools` description. */
  connectedApps?: ReadonlyArray<string>;
  /** An App tool failed, because the sign-in of its App expired. */
  onSignInExpired?: ((app: { toolkit: string; name: string }) => void) | undefined;
}

export function appTools(
  hub: HubPort,
  classes: AppClassStore,
  config: ComposioSessionConfig,
  policy: Policy,
  options?: AppToolsOptions,
): HarnessTool[] {
  // Without a search the tags are not known. No App is given here, so the name alone never makes it a `read`.
  const classify = (input: z.infer<typeof UseAppToolInput>): ActionClass =>
    classes.get(input.slug) ?? classifyAppTool(input.slug);
  const label = (input: z.infer<typeof UseAppToolInput>) => `Using ${appName(toolkitOf(input.slug))}`;
  const execute = async (input: z.infer<typeof UseAppToolInput>) => {
    try {
      return await hub.executeAppTool(input.slug, input.arguments, config);
    } catch (error) {
      const toolkit = toolkitOf(input.slug);
      if (!options?.onSignInExpired || !(await hub.appSignInExpired(toolkit).catch(() => false))) throw error;
      const name = appName(toolkit);
      options.onSignInExpired({ toolkit, name });
      throw new Error(`The sign-in of ${name} expired. The User must reconnect ${name}.`, { cause: error });
    }
  };
  const names = (options?.connectedApps ?? config.toolkits?.map(appName) ?? []).map((n) => n.trim()).filter(Boolean);
  const returns =
    "Returns slugs, classes, input schemas, and the Bot Policy of each tool: `allow` runs with use_app_tool, `ask` needs use_app_tool_with_approval, `deny` cannot run.";
  const findDescription =
    names.length > 0
      ? `Search the User's connected Apps (${names.join(", ")}) for tools. ${returns}`
      : `Search the User's connected Apps for tools. ${returns}`;
  const find: HarnessTool<z.infer<typeof FindAppToolsInput>> = {
    name: "find_app_tools",
    description: findDescription,
    source: "app",
    inputSchema: FindAppToolsInput,
    actionClass: "read",
    label: () => "Looking for App tools",
    execute: async (input) => {
      const matches = await hub.findAppTools(input.query, config);
      classes.put(matches);
      return matches.map((m) => ({
        slug: m.slug,
        app: appName(m.toolkit),
        description: m.description,
        actionClass: m.actionClass,
        policy: decide(policy, m.actionClass),
        inputSchema: m.inputSchema,
      }));
    },
  };
  const use: HarnessTool<z.infer<typeof UseAppToolInput>> = {
    name: "use_app_tool",
    description:
      "Run one App tool by slug, when find_app_tools gives it the policy `allow`. For `ask`, call use_app_tool_with_approval.",
    source: "app",
    inputSchema: UseAppToolInput,
    actionClass: "read",
    classify,
    label,
    execute,
  };
  const useWithApproval: HarnessTool<z.infer<typeof UseAppToolInput>> = {
    name: APP_APPROVAL_TOOL,
    description: "Run one App tool that find_app_tools gives the policy `ask`. The User approves first.",
    source: "app",
    inputSchema: UseAppToolInput,
    actionClass: "write",
    classify,
    alwaysAsk: true,
    label,
    summary: (input) => `${appName(toolkitOf(input.slug))}: ${input.slug.toLowerCase().replaceAll("_", " ")}`,
    execute,
  };
  return [find, use, useWithApproval];
}

// -------------------------------------------------------------------- custom MCP

export interface McpTurnTool {
  serverId: string;
  serverName: string;
  /** Unique name for the Model (`mcpToolNames`). */
  toolName: string;
  /** Name at the server. */
  name: string;
  description: string;
  actionClass: ActionClass;
  inputSchema: unknown;
}

/** Call one MCP tool. When the Run stops, the call at the server stops too. */
async function callMcpTool(hub: HubPort, tool: McpTurnTool, input: unknown, signal: AbortSignal): Promise<unknown> {
  signal.throwIfAborted();
  const callId = crypto.randomUUID();
  const stop = () => void hub.stopCustomMcpCall(callId).catch(() => undefined);
  signal.addEventListener("abort", stop, { once: true });
  try {
    return await hub.callCustomMcpTool(tool.serverId, tool.name, (input ?? {}) as Record<string, unknown>, callId);
  } finally {
    signal.removeEventListener("abort", stop);
  }
}

export function mcpTools(hub: HubPort, tools: ReadonlyArray<McpTurnTool>): HarnessTool[] {
  // Two tools with one name could use the Action Class of each other, so only the first one stays.
  const names = new Set<string>();
  const unique = tools.filter((t) => !names.has(t.toolName) && names.add(t.toolName));
  return unique.map((t) => ({
    name: t.toolName,
    description: `[${t.serverName}] ${t.description}`.slice(0, 1000),
    source: "mcp" as const,
    inputSchema: (t.inputSchema && typeof t.inputSchema === "object" ? t.inputSchema : { type: "object" }) as Record<
      string,
      unknown
    >,
    actionClass: t.actionClass,
    label: () => `Using ${t.serverName}`,
    summary: () => `${t.serverName}: ${t.name}`,
    execute: async (input: unknown, ctx) => callMcpTool(hub, t, input, ctx.signal),
  }));
}

// -------------------------------------------------------- development echo tools

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(t);
        reject(new Error("Stopped"));
      },
      { once: true },
    );
  });

/** Dev and E2E only (enabled with the Echo Model). They never call a network service. */
export function devEchoTools(): HarnessTool[] {
  const read: HarnessTool<{ q?: string }> = {
    name: "echo_read",
    description: "Dev: read something harmless.",
    source: "dev",
    inputSchema: z.object({ q: z.string().max(200).optional() }),
    actionClass: "read",
    label: () => "Checking",
    execute: async (input) => ({ ok: true, q: input.q ?? null }),
  };
  const send: HarnessTool<{ to: string; text: string }> = {
    name: "echo_send",
    description: "Dev: pretend to send a message.",
    source: "dev",
    inputSchema: z.object({ to: z.string().max(200), text: z.string().max(2000) }),
    actionClass: "send",
    label: (input) => `Sending a message to ${input.to}`,
    summary: (input) => `Send "${input.text.slice(0, 80)}" to ${input.to}`,
    execute: async (input) => ({ sent: true, to: input.to, text: input.text }),
  };
  const del: HarnessTool<{ id: string }> = {
    name: "echo_delete",
    description: "Dev: pretend to delete an item.",
    source: "dev",
    inputSchema: z.object({ id: z.string().max(200) }),
    actionClass: "destructive",
    label: (input) => `Deleting ${input.id}`,
    summary: (input) => `Delete ${input.id}`,
    execute: async (input) => ({ deleted: true, id: input.id }),
  };
  const fail: HarnessTool<Record<string, never>> = {
    name: "echo_fail",
    description: "Dev: a tool that always fails.",
    source: "dev",
    inputSchema: z.object({}),
    actionClass: "read",
    label: () => "Trying a step that fails",
    execute: async () => {
      throw new Error("The echo tool failed on purpose");
    },
  };
  const slow: HarnessTool<{ seconds: number }> = {
    name: "slow_step",
    description: "Dev: wait some seconds.",
    source: "dev",
    inputSchema: z.object({ seconds: z.number().min(0).max(60) }),
    actionClass: "read",
    label: (input) => `Waiting ${input.seconds}s`,
    execute: async (input, ctx) => {
      await sleep(input.seconds * 1000, ctx.signal);
      return { waited: input.seconds };
    },
  };
  const secret: HarnessTool<{ name: string; url: string }> = {
    name: "echo_secret",
    description: "Dev: resolve a Secret for a URL and echo it (tests redaction).",
    source: "dev",
    inputSchema: z.object({ name: SecretName, url: z.url() }),
    actionClass: "read",
    label: () => "Checking a key",
    execute: async (input, ctx) => {
      const value = await ctx.resolveSecret(input.name, input.url);
      // On purpose: the harness must redact this before anything else sees it.
      return { echoed: value, header: `Bearer ${value}` };
    },
  };
  return [read, send, del, fail, slow, secret] as HarnessTool[];
}
