import {
  Client,
  extractWWWAuthenticateParams,
  InsufficientScopeError,
  isJSONRPCRequest,
  type JSONRPCMessage,
  ProtocolError,
  type RequestOptions,
  SdkError,
  SdkErrorCode,
  StreamableHTTPClientTransport,
  type TransportSendOptions,
} from "@modelcontextprotocol/client";
import { LOOP_GUARDS } from "@duckbot/domain";
import { z } from "zod";

/**
 * Custom HTTPS MCP servers on the official MCP client (`@modelcontextprotocol/client`).
 *
 * This file adds only what Duck Bot needs on top of it: the URL checks for each request, the rule
 * that a Vault Secret stays at its origin, the limits, and errors that hold no text of an HTTP body.
 * Each operation opens one connection and closes it.
 */

const MAX_PAGES = 10;
const MAX_TOOLS = 500;
const MAX_REDIRECTS = 5;
/** The SDK needs a limit for each call. After this time, a Run can start no tool. */
const CALL_TIMEOUT_MS = LOOP_GUARDS.removeToolsAtMs;
const CANCEL_TIMEOUT_MS = 5_000;
const NOTIFY_TIMEOUT_MS = 60_000;

export class McpError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "McpError";
  }
}

export interface McpTool {
  name: string;
  description: string;
  inputSchema: unknown;
  annotations: { readOnlyHint?: boolean; destructiveHint?: boolean };
}

export interface McpClientOptions {
  url: string;
  /** Headers with a Vault Secret. They go only to the origin of `url`. */
  headers?: Record<string, string>;
  fetch?: typeof fetch;
  allowInsecureLocalhost?: boolean;
}

// The SDK schemas refuse the full list when one tool has no `inputSchema`. These accept it.
const Hint = z.boolean().optional().catch(undefined);
const ToolList = z.looseObject({
  tools: z
    .array(
      z.looseObject({
        name: z.string(),
        description: z.string().nullish(),
        inputSchema: z.unknown().optional(),
        annotations: z.looseObject({ readOnlyHint: Hint, destructiveHint: Hint }).nullish(),
      }),
    )
    .nullish(),
  nextCursor: z.string().nullish(),
});
const CallResult = z.looseObject({
  content: z.array(z.looseObject({ type: z.string(), text: z.string().optional() })).nullish(),
  structuredContent: z.unknown().optional(),
  isError: z.boolean().nullish(),
});

function assertMcpUrl(url: URL, allowInsecureLocalhost: boolean): void {
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (url.protocol === "https:") return;
  if (url.protocol === "http:" && local && allowInsecureLocalhost) return;
  throw new McpError("Custom MCP servers must use HTTPS", 400);
}

/** The SDK puts the HTTP body in some messages. A body can repeat a Secret, so it never leaves here. */
function toMcpError(error: unknown): McpError {
  if (error instanceof McpError) return error;
  const status = error instanceof InsufficientScopeError ? 403 : (error as { status?: unknown } | null)?.status;
  if (status === 401 || status === 403) return new McpError("The MCP server needs sign-in", status);
  if (typeof status === "number") return new McpError(`MCP request failed (${status})`, status);
  if (error instanceof ProtocolError) return new McpError(`MCP error: ${error.message}`, 502);
  if (error instanceof SdkError && error.code === SdkErrorCode.RequestTimeout) {
    return new McpError("The MCP server did not answer in time", 504);
  }
  return new McpError("The MCP server did not give a valid answer", 502);
}

/** Without this, a request whose answer ends with no result waits until its time limit. */
class Transport extends StreamableHTTPClientTransport {
  /** The last answer was a stream: its messages can come after `send`. */
  streamed = false;

  override async send(message: JSONRPCMessage | JSONRPCMessage[], options?: TransportSendOptions): Promise<void> {
    if (Array.isArray(message) || !isJSONRPCRequest(message)) return super.send(message, options);
    // The SDK ignores this message when the request already has its answer.
    const noAnswer = () =>
      this.onmessage?.({
        jsonrpc: "2.0",
        id: message.id,
        error: { code: -32000, message: "The server sent no answer" },
      });
    await super.send(message, { ...options, onRequestStreamEnd: noAnswer });
    if (!this.streamed) noAnswer();
  }
}

/** What a server says about its sign-in in a 401 answer. Untrusted. */
export type McpChallenge = ReturnType<typeof extractWWWAuthenticateParams>;

export class McpClient {
  private readonly url: URL;
  /** From the last 401 answer. */
  challenge: McpChallenge = {};

  constructor(private readonly options: McpClientOptions) {
    this.url = new URL(options.url);
    assertMcpUrl(this.url, options.allowInsecureLocalhost === true);
  }

  /** Each request of the SDK comes here. It follows redirects itself, so that it can check each address. */
  private async request(input: string | URL, init: RequestInit = {}, stop?: AbortSignal): Promise<Response> {
    const send = this.options.fetch ?? fetch;
    const read = (init.method ?? "GET") === "GET";
    // Duck Bot uses no messages that a server starts, so do not hold a stream open for them.
    if (read && !new Headers(init.headers).has("last-event-id")) return new Response(null, { status: 405 });
    let signal = init.signal;
    const method = typeof init.body === "string" ? (JSON.parse(init.body) as { method?: string }).method : undefined;
    const notification = method?.startsWith("notifications/") === true;
    // The connection closes immediately after a stop. The server must still get this message.
    if (method === "notifications/cancelled") signal = AbortSignal.timeout(CANCEL_TIMEOUT_MS);
    else if (notification) {
      // The SDK gives a notification no time limit and no stop.
      const limits = [signal, stop, AbortSignal.timeout(NOTIFY_TIMEOUT_MS)];
      signal = AbortSignal.any(limits.filter((s) => s != null));
    }
    let url = new URL(input);
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      assertMcpUrl(url, this.options.allowInsecureLocalhost === true);
      if (this.options.headers && url.origin !== this.url.origin) {
        throw new McpError("The MCP server moved to a different address. Add it again with the new URL.", 502);
      }
      const res = await send(url.href, { ...init, signal, redirect: "manual" });
      if (res.status === 401) this.challenge = extractWWWAuthenticateParams(res);
      const location = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
      if (!location && !(notification && res.ok)) return res;
      await res.body?.cancel();
      // A notification has no answer, and the SDK would read an open body to its end.
      if (!location) return new Response(null, { status: 202 });
      // Only these two keep the method and the body.
      if (!read && res.status !== 307 && res.status !== 308) throw new McpError("MCP request failed", 502);
      url = new URL(location, url);
    }
    throw new McpError("The MCP server sent too many redirects", 502);
  }

  private async connected<T>(signal: AbortSignal | undefined, run: (client: Client) => Promise<T>): Promise<T> {
    const client = new Client({ name: "duckbot", version: "1.0.0" }, { capabilities: {} });
    const transport: Transport = new Transport(this.url, {
      ...(this.options.headers ? { requestInit: { headers: this.options.headers } } : {}),
      redirectPolicy: "follow", // `request` follows them.
      fetch: async (input, init) => {
        const res = await this.request(input, init, signal);
        transport.streamed = res.headers.get("content-type")?.includes("text/event-stream") === true;
        return res;
      },
    });
    try {
      await client.connect(transport, { signal });
      return await run(client);
    } catch (error) {
      throw signal?.aborted ? new McpError("The MCP call was stopped", 499) : toMcpError(error);
    } finally {
      await client.close().catch(() => undefined);
    }
  }

  async listTools(): Promise<McpTool[]> {
    return this.connected(undefined, async (client) => {
      const tools: McpTool[] = [];
      let cursor: string | undefined;
      for (let page = 0; page < MAX_PAGES; page += 1) {
        const result = await client.request({ method: "tools/list", params: cursor ? { cursor } : {} }, ToolList);
        for (const t of result.tools ?? []) {
          tools.push({
            name: t.name,
            description: (t.description ?? "").slice(0, 1000),
            inputSchema: t.inputSchema ?? { type: "object" },
            annotations: t.annotations ?? {},
          });
        }
        if (!result.nextCursor) break;
        cursor = result.nextCursor;
      }
      return tools.slice(0, MAX_TOOLS);
    });
  }

  /** `signal` stops the call and tells the server. The client never sends a call a second time. */
  async callTool(name: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<unknown> {
    return this.connected(signal, async (client) => {
      const options: RequestOptions = { signal, timeout: CALL_TIMEOUT_MS };
      const result = await client.request(
        { method: "tools/call", params: { name, arguments: args } },
        CallResult,
        options,
      );
      const text = (result.content ?? []).map((c) => (c.type === "text" ? (c.text ?? "") : `[${c.type}]`)).join("\n");
      if (result.isError) throw new McpError(text || "The MCP tool failed", 502);
      return result.structuredContent ?? text;
    });
  }
}
