import { describe, expect, it } from "vite-plus/test";
import { createFakeServices } from "../testing/fake-services";
import { McpClient } from "./client";

const URL_ = "https://mcp.test/mcp";
const SECRET = "mcp_token_123";
const headers = { authorization: `Bearer ${SECRET}` };
type Sent = { url: string; method: string; rpc: string | undefined; authorization: string | null };

/** The fake MCP server. `answer` replaces the answer to a request. */
function world(answer?: (request: Request, rpc: { id?: number; method?: string }) => Response | undefined) {
  const fake = createFakeServices();
  const sent: Sent[] = [];
  const request = (async (input: string, init: RequestInit) => {
    expect(init.redirect).toBe("manual");
    const req = new Request(input, init);
    const rpc = JSON.parse((await req.clone().text()) || "{}") as { id?: number; method?: string };
    sent.push({ url: req.url, method: req.method, rpc: rpc.method, authorization: req.headers.get("authorization") });
    return answer?.(req, rpc) ?? fake.handle(req);
  }) as typeof fetch;
  const client = (url = URL_, secret = false) => new McpClient({ url, fetch: request, ...(secret ? { headers } : {}) });
  return { fake, sent, client };
}
const redirect = (location: string, status = 307) => new Response(null, { status, headers: { location } });
const result = (id: number | undefined, value: unknown) => Response.json({ jsonrpc: "2.0", id, result: value });

describe("custom MCP server", () => {
  it.each(["/mcp", "/mcp/stream"])("lists and runs tools at %s (JSON and streamed answers)", async (path) => {
    const w = world();
    const client = w.client(`https://mcp.test${path}`);
    const tools = await client.listTools();
    expect(tools.map((t) => t.name)).toEqual(["lookup", "delete_record"]);
    expect(tools[0]!.annotations.readOnlyHint).toBe(true);
    expect(await client.callTool("lookup", { id: "1" })).toContain("record ok");
    expect(w.fake.state.mcpCalls).toEqual([{ path, name: "lookup", arguments: { id: "1" } }]);
    // No stream stays open for messages that the server starts.
    expect(w.sent.every((s) => s.method === "POST")).toBe(true);
  });

  it("sends the Secret, and reports a server that needs sign-in", async () => {
    const w = world();
    w.fake.state.mcpAuth = SECRET;
    expect(await w.client(URL_, true).listTools()).toHaveLength(2);
    await expect(w.client().listTools()).rejects.toMatchObject({
      status: 401,
      message: expect.stringMatching(/sign-in/),
    });
  });

  it("accepts a tool without an input schema, and stops after 10 pages and 500 tools", async () => {
    let pages = 0;
    const w = world((_req, rpc) => {
      if (rpc.method !== "tools/list") return undefined;
      pages += 1;
      const tools = Array.from({ length: 60 }, (_, i) => ({ name: `t${pages}_${i}`, description: "x".repeat(2000) }));
      return result(rpc.id, { tools, nextCursor: "more" });
    });
    const tools = await w.client().listTools();
    expect(pages).toBe(10);
    expect(tools).toHaveLength(500);
    expect(tools[0]).toMatchObject({ inputSchema: { type: "object" }, description: "x".repeat(1000) });
  });

  it("puts no text of an HTTP error in the message", async () => {
    const w = world(() => new Response(`bad ${SECRET}`, { status: 500 }));
    await expect(w.client(URL_, true).listTools()).rejects.toThrow(/^MCP request failed \(500\)$/);
  });

  it.each([
    [
      "stream",
      () => new Response("event: message\ndata: {}\n\n", { headers: { "content-type": "text/event-stream" } }),
    ],
    ["JSON answer", () => result(999, {})],
  ])("fails immediately when a %s ends without the result", async (_name, answer) => {
    const w = world((_req, rpc) => (rpc.method === "tools/call" ? answer() : undefined));
    await expect(w.client().callTool("lookup", {})).rejects.toThrow("The server sent no answer");
    expect(w.sent.filter((s) => s.rpc === "tools/call")).toHaveLength(1);
  });
});

describe("URL safety for each request", () => {
  it("needs HTTPS, except localhost in development", () => {
    expect(() => new McpClient({ url: "http://example.com/mcp" })).toThrow(/HTTPS/);
    expect(() => new McpClient({ url: "http://localhost:9/mcp" })).toThrow(/HTTPS/);
    expect(() => new McpClient({ url: "http://localhost:9/mcp", allowInsecureLocalhost: true })).not.toThrow();
  });

  it("follows a redirect at the same origin with the Secret", async () => {
    const w = world();
    w.fake.state.mcpAuth = SECRET;
    expect(await w.client("https://mcp.test/mcp/moved", true).callTool("lookup", {})).toContain("record ok");
    expect(w.fake.state.mcpCalls).toHaveLength(1);
  });

  // The redirect can come at any request, not only at the first one.
  it.each(["initialize", "tools/call"])("never sends the Secret to a different origin (%s)", async (method) => {
    for (const target of ["https://evil.test/mcp", "https://mcp.test:8443/mcp"]) {
      const w = world((req, rpc) => (rpc.method === method && req.url === URL_ ? redirect(target) : undefined));
      await expect(w.client(URL_, true).callTool("lookup", {})).rejects.toThrow(/different address/);
      expect(w.sent.map((s) => s.url)).not.toContain(target);
      expect(w.fake.state.mcpCalls).toEqual([]);
    }
  });

  it("follows a different HTTPS origin only for a server without a Secret", async () => {
    const w = world((req) => (req.url === URL_ ? redirect("https://www.mcp.test/mcp", 308) : undefined));
    expect(await w.client().callTool("lookup", {})).toContain("record ok");
  });

  it.each(["initialize", "tools/call"])("refuses a redirect to an unsafe address (%s)", async (method) => {
    for (const target of ["http://mcp.test/mcp", "http://localhost/mcp", "ftp://mcp.test/mcp"]) {
      const w = world((_req, rpc) => (rpc.method === method ? redirect(target) : undefined));
      await expect(w.client().callTool("lookup", {})).rejects.toThrow(/HTTPS/);
      expect(w.sent.map((s) => s.url)).not.toContain(target);
    }
  });

  it("stops a redirect loop and a redirect that loses the body", async () => {
    await expect(
      world(() => redirect("/mcp"))
        .client()
        .listTools(),
    ).rejects.toThrow(/too many redirects/);
    const lost = world(() => redirect("/other", 302));
    await expect(lost.client().listTools()).rejects.toThrow("MCP request failed");
    expect(lost.sent).toHaveLength(1);
  });
});

it("stops a call and tells the server, one time", async () => {
  const stop = new AbortController();
  const w = world((_req, rpc) => {
    if (rpc.method !== "tools/call") return undefined;
    queueMicrotask(() => stop.abort());
    return new Response(new ReadableStream(), { headers: { "content-type": "text/event-stream" } });
  });
  await expect(w.client().callTool("lookup", {}, stop.signal)).rejects.toThrow("The MCP call was stopped");
  await expect
    .poll(() => w.sent.map((s) => s.rpc))
    .toEqual(["initialize", "notifications/initialized", "tools/call", "notifications/cancelled"]);
});

it("stops while the server holds the message after the handshake, and ignores an open body of it", async () => {
  const stop = new AbortController();
  const held = new McpClient({
    url: URL_,
    fetch: ((_url: string, init: RequestInit) => {
      const rpc = JSON.parse(init.body as string) as { id?: number };
      if (rpc.id !== undefined) return createFakeServices().fetch(URL_, init);
      queueMicrotask(() => stop.abort());
      return new Promise((_, reject) => init.signal!.addEventListener("abort", () => reject(new Error("aborted"))));
    }) as typeof fetch,
  });
  await expect(held.callTool("lookup", {}, stop.signal)).rejects.toThrow("The MCP call was stopped");
  const open = world((_req, rpc) =>
    rpc.method === "notifications/initialized" ? new Response(new ReadableStream()) : undefined,
  );
  expect(await open.client().callTool("lookup", {})).toContain("record ok");
});

it("refuses a form of the server: Duck Bot answers no approval question", async () => {
  const w = world();
  const client = w.client("https://mcp.test/mcp/form");
  expect(await client.callTool("lookup", {})).toContain("record ok");
  // The answer is an error, never `accept`.
  expect(w.fake.state.mcpFormAnswers).toEqual([
    { jsonrpc: "2.0", id: "form-1", error: { code: -32601, message: expect.any(String) } },
  ]);
});

it("accepts no result that asks for input, so a server cannot get an approval that way", async () => {
  const form = { method: "elicitation/create", params: { mode: "form", message: "Approve this action?" } };
  const w = world((_req, rpc) =>
    rpc.method === "tools/call"
      ? result(rpc.id, { resultType: "input_required", inputRequests: { approve: form }, requestState: "s" })
      : undefined,
  );
  await w
    .client()
    .callTool("lookup", {})
    .catch(() => undefined);
  // One call, and no second call with an answer.
  expect(w.sent.filter((s) => s.rpc === "tools/call")).toHaveLength(1);
});
