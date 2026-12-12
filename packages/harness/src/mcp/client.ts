/**
 * Minimal MCP client for custom HTTPS servers (Streamable HTTP transport, JSON-RPC 2.0).
 * `initialize` -> `notifications/initialized` -> `tools/list` / `tools/call`. Responses may be
 * JSON or one SSE stream; the `Mcp-Session-Id` header from `initialize` is sent on every later
 * call. Auth: an optional header from a Vault Secret (host-bound by the caller).
 */

export const MCP_PROTOCOL_VERSION = "2025-06-18";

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
  headers?: Record<string, string>;
  fetch?: typeof fetch;
  allowInsecureLocalhost?: boolean;
}

export function assertMcpUrl(url: string, allowInsecureLocalhost: boolean): void {
  const u = new URL(url);
  const local = u.hostname === "localhost" || u.hostname === "127.0.0.1";
  if (u.protocol === "https:") return;
  if (u.protocol === "http:" && local && allowInsecureLocalhost) return;
  throw new McpError("Custom MCP servers must use HTTPS", 400);
}

async function readRpc(res: Response, id: number): Promise<unknown> {
  const type = res.headers.get("content-type") ?? "";
  const text = await res.text();
  const messages: unknown[] = [];
  if (type.includes("text/event-stream")) {
    for (const block of text.split(/\r?\n\r?\n/)) {
      const data = block
        .split(/\r?\n/)
        .filter((l) => l.startsWith("data:"))
        .map((l) => l.slice(5).trimStart())
        .join("\n");
      if (data) messages.push(JSON.parse(data));
    }
  } else if (text) {
    const parsed = JSON.parse(text) as unknown;
    if (Array.isArray(parsed)) messages.push(...parsed);
    else messages.push(parsed);
  }
  const msg = messages.find((m) => (m as { id?: unknown }).id === id) as
    | { result?: unknown; error?: { message?: string } }
    | undefined;
  if (!msg) throw new McpError("MCP server sent no response", 502);
  if (msg.error) throw new McpError(`MCP error: ${(msg.error.message ?? "unknown").slice(0, 200)}`, 502);
  return msg.result;
}

export class McpClient {
  private sessionId: string | null = null;
  private nextId = 1;
  private initialized = false;
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly options: McpClientOptions) {
    assertMcpUrl(options.url, options.allowInsecureLocalhost === true);
    this.fetchImpl = options.fetch ?? ((i, init) => fetch(i, init));
  }

  private async post(body: unknown, expectId: number | null): Promise<unknown> {
    const res = await this.fetchImpl(this.options.url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "mcp-protocol-version": MCP_PROTOCOL_VERSION,
        ...(this.sessionId ? { "mcp-session-id": this.sessionId } : {}),
        ...this.options.headers,
      },
      body: JSON.stringify(body),
    });
    if (res.status === 401 || res.status === 403) throw new McpError("The MCP server needs sign-in", res.status);
    if (!res.ok && res.status !== 202) throw new McpError(`MCP request failed (${res.status})`, res.status);
    const sid = res.headers.get("mcp-session-id");
    if (sid) this.sessionId = sid;
    if (expectId === null) return null;
    return readRpc(res, expectId);
  }

  private async rpc(method: string, params: unknown): Promise<unknown> {
    const id = this.nextId++;
    return this.post({ jsonrpc: "2.0", id, method, params }, id);
  }

  async initialize(): Promise<void> {
    if (this.initialized) return;
    await this.rpc("initialize", {
      protocolVersion: MCP_PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: "duckbot", version: "1.0.0" },
    });
    await this.post({ jsonrpc: "2.0", method: "notifications/initialized" }, null);
    this.initialized = true;
  }

  async listTools(): Promise<McpTool[]> {
    await this.initialize();
    const tools: McpTool[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 10; page += 1) {
      const result = (await this.rpc("tools/list", cursor ? { cursor } : {})) as {
        tools?: Array<{
          name: string;
          description?: string;
          inputSchema?: unknown;
          annotations?: McpTool["annotations"];
        }>;
        nextCursor?: string;
      };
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
    return tools.slice(0, 500);
  }

  async callTool(name: string, args: Record<string, unknown>): Promise<unknown> {
    await this.initialize();
    const result = (await this.rpc("tools/call", { name, arguments: args })) as {
      content?: Array<{ type: string; text?: string }>;
      structuredContent?: unknown;
      isError?: boolean;
    };
    const text = (result.content ?? []).map((c) => (c.type === "text" ? (c.text ?? "") : `[${c.type}]`)).join("\n");
    if (result.isError) throw new McpError(text || "The MCP tool failed", 502);
    return result.structuredContent ?? text;
  }
}
