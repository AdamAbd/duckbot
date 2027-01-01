import { migrations } from "@duckbot/db/user-hub";
import { migrateDurableObject } from "@duckbot/db";
import { presetPolicy } from "@duckbot/domain";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import type { HarnessEnv } from "../env";
import { DEV_VAULT_MASTER_KEY } from "../permissions/vault-crypto";
import { fakeDoStorage } from "../testing/do-sqlite";
import { createFakeServices } from "../testing/fake-services";
import { mcpToolName } from "../mcp/tool-names";
import { mcpTools, type HubPort } from "../tools/builtin";

/** Custom MCP servers in the real `UserHub`, on fake Durable Object storage and a fake MCP server. */

vi.mock("../rpc", () => ({
  agentStub: async () => undefined,
}));
vi.mock("agents", () => ({
  Agent: class {
    constructor(
      readonly ctx: unknown,
      readonly env: unknown,
    ) {}
  },
}));
const { UserHub } = await import("./user-hub");

const SECRET = "mcp_token_123";

function world(storage = fakeDoStorage()) {
  const fake = createFakeServices();
  const answer: { call?: () => Response } = {};
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) =>
    answer.call && String(init?.body).includes("tools/call") ? answer.call() : fake.fetch(input, init),
  );
  const hub = new UserHub(
    { storage, waitUntil: () => undefined } as never,
    { ENVIRONMENT: "test", VAULT_MASTER_KEY: DEV_VAULT_MASTER_KEY } as unknown as HarnessEnv as never,
  );
  Object.assign(hub, { name: "user_1" });
  hub.onStart();
  const add = async (name: string, path: string, actionClass: "read" | "destructive") => {
    const server = await hub.addCustomMcpServer({ name, url: `https://mcp.test${path}` });
    await hub.confirmCustomMcpTools(server.id, { tools: [{ name: "lookup", actionClass }] });
    return server.id;
  };
  return { fake, hub, add, answer, storage };
}

beforeEach(() => {
  for (const level of ["log", "info", "warn", "error"] as const) vi.spyOn(console, level).mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("keeps two servers with the same name and the same tool name apart", async () => {
  const w = world();
  const first = await w.add("Notes", "/mcp", "read");
  const second = await w.add("Notes", "/mcp/stream", "destructive");
  const tools = await w.hub.customMcpToolsForTurn();
  expect(tools.map((t) => [t.serverId, t.name, t.actionClass])).toEqual([
    [first, "lookup", "read"],
    [second, "lookup", "destructive"],
  ]);
  expect(new Set(tools.map((t) => t.toolName)).size).toBe(2);
  for (const t of tools) expect(t.toolName).toMatch(/^mcp_notes_[0-9a-f]{8}_lookup$/);
  for (const t of tools) await w.hub.callCustomMcpTool(t.serverId, t.name, {}, crypto.randomUUID());
  expect(w.fake.state.mcpCalls.map((c) => c.path)).toEqual(["/mcp", "/mcp/stream"]);
  // The names and the classes stay after a restart and a refresh.
  await w.hub.refreshCustomMcpServer(first);
  expect(await world(w.storage).hub.customMcpToolsForTurn()).toEqual(tools);
  // A server that comes back is a new server: an old Approval cannot run its tool.
  await w.hub.removeCustomMcpServer(first);
  await w.add("Notes", "/mcp", "read");
  expect((await w.hub.customMcpToolsForTurn()).map((t) => t.toolName)).not.toContain(tools[0]!.toolName);
});

/** A database from before #195. */
function oldStorage(servers: Array<{ id: string; name: string; tools: Array<[string, string | null]> }>) {
  const storage = fakeDoStorage();
  const at = migrations.findIndex((m) => m.tag === "0007_mcp_tool_prefix");
  migrateDurableObject(storage as never, migrations.slice(0, at));
  for (const s of servers) {
    const tools = s.tools.map(([name, actionClass]) => ({
      name,
      description: "",
      suggestedActionClass: "destructive",
      actionClass,
    }));
    storage.db
      .prepare(
        "INSERT INTO mcp_servers (id, name, url, status, auth_secret_name, tools, created_at, updated_at) VALUES (?, ?, 'https://mcp.test/mcp', 'connected', NULL, ?, 1, 1)",
      )
      .run(s.id, s.name, JSON.stringify(tools));
  }
  return storage;
}
const read = async (hub: InstanceType<typeof UserHub>) =>
  (await hub.customMcpToolsForTurn()).map((t) => [t.serverId, t.toolName, t.name, t.actionClass]);

it("keeps the names, the classes, and the tools that are off of a server from before", async () => {
  const w = world(
    oldStorage([
      {
        id: "mcp_11111111-a",
        name: "My Notes",
        tools: [
          ["lookup", "read"],
          ["files.write", "write"],
          ["delete_record", null],
        ],
      },
      { id: "mcp_22222222-b", name: "Wiki", tools: [["lookup", "destructive"]] },
    ]),
  );
  const before = [
    ["mcp_11111111-a", "mcp_my_notes_lookup", "lookup", "read"],
    ["mcp_11111111-a", mcpToolName("my_notes", "files.write"), "files.write", "write"],
    ["mcp_22222222-b", "mcp_wiki_lookup", "lookup", "destructive"],
  ];
  expect(await read(w.hub)).toEqual(before);
  await w.add("Wiki", "/mcp", "read");
  expect((await read(world(w.storage).hub)).slice(0, 3)).toEqual(before);
  expect(await w.hub.callCustomMcpTool("mcp_11111111-a", "lookup", {}, "c1")).toContain("record ok");
  await expect(w.hub.callCustomMcpTool("mcp_11111111-a", "delete_record", {}, "c2")).rejects.toThrow("not confirmed");
});

it("gives a new name to each old server whose names could be the same, so an old Approval matches none", async () => {
  const w = world(
    oldStorage([
      { id: "mcp_11111111-a", name: "Notes", tools: [["lookup", "read"]] },
      { id: "mcp_22222222-b", name: "notes!", tools: [["lookup", "destructive"]] },
      // `mcp_team_a_x` could be the tool `a_x` of `Team` or the tool `x` of `Team A`.
      { id: "mcp_33333333-c", name: "Team", tools: [["a_x", "read"]] },
      { id: "mcp_44444444-d", name: "Team A", tools: [["x", "destructive"]] },
    ]),
  );
  expect(await read(w.hub)).toEqual([
    ["mcp_11111111-a", "mcp_notes_11111111_lookup", "lookup", "read"],
    ["mcp_22222222-b", "mcp_notes_22222222_lookup", "lookup", "destructive"],
    ["mcp_33333333-c", "mcp_team_33333333_a_x", "a_x", "read"],
    ["mcp_44444444-d", "mcp_team_a_44444444_x", "x", "destructive"],
  ]);
});

it("keeps two tools of one server apart when their short names are the same", () => {
  const long = "a_tool_with_a_name_that_is_longer_than_the_limit_";
  const tools = ["a.b", "a_b", "a/b", `${long}1`, `${long}2`];
  const names = tools.map((tool) => mcpToolName("abcdefghijkl_12345678", tool));
  expect(new Set(names).size).toBe(tools.length);
  expect(names[1]).toBe("mcp_abcdefghijkl_12345678_a_b");
  for (const name of names) expect(name).toMatch(/^[A-Za-z0-9_-]{1,64}$/);
});

it("keeps the Secret out of the result and out of an error", async () => {
  const w = world();
  w.fake.state.mcpAuth = SECRET;
  const binding = { host: "mcp.test", header: "authorization", scheme: "Bearer " };
  await w.hub.saveSecret({ name: "NOTES_TOKEN", kind: "tool", vendor: null, binding, value: SECRET });
  const { id } = await w.hub.addCustomMcpServer({
    name: "Notes",
    url: "https://mcp.test/mcp",
    authSecretName: "NOTES_TOKEN",
  });
  await w.hub.confirmCustomMcpTools(id, { tools: [{ name: "lookup", actionClass: "read" }] });
  expect(await w.hub.callCustomMcpTool(id, "lookup", {}, "c1")).toBe("record ok (auth Bearer [secret])");
  w.answer.call = () =>
    Response.json({
      jsonrpc: "2.0",
      id: 1,
      result: { isError: true, content: [{ type: "text", text: `no ${SECRET}` }] },
    });
  await expect(w.hub.callCustomMcpTool(id, "lookup", {}, "c2")).rejects.toThrow("[conflict] no [secret]");
});

it("stops only the call that the Run asks for", async () => {
  const w = world();
  const id = await w.add("Notes", "/mcp", "read");
  w.answer.call = vi.fn(() => new Response(new ReadableStream(), { headers: { "content-type": "text/event-stream" } }));
  const ended: string[] = [];
  for (const call of ["c1", "c2"])
    void w.hub.callCustomMcpTool(id, "lookup", {}, call).catch((e: Error) => ended.push(`${call} ${e.message}`));
  await vi.waitFor(() => expect(w.answer.call).toHaveBeenCalledTimes(2));
  await w.hub.stopCustomMcpCall("c1");
  await vi.waitFor(() => expect(ended).toEqual(["c1 [conflict] The MCP call was stopped"]));
  await w.hub.stopCustomMcpCall("c2");
  await vi.waitFor(() => expect(ended).toHaveLength(2));
});

it("shows a tool that is not confirmed as unknown, and decides from the class that is saved now", async () => {
  const w = world();
  const id = await w.add("Notes", "/mcp", "read");
  const tools = await mcpTools(w.hub as unknown as HubPort, presetPolicy("ask-for-changes"), {
    isServerOn: () => true,
  });
  const [find, use] = tools;
  expect(tools.map((t) => t.name)).toEqual(["find_mcp_tools", "use_mcp_tool"]);
  // The description of `delete_record` matches, but the User did not confirm it.
  const found = await find!.execute({ query: "delete record" }, {} as never);
  expect(found).toMatchObject([{ server: "Notes", name: "lookup", actionClass: "read", policy: "allow" }]);
  const { tool } = (found as Array<{ tool: string }>)[0]!;
  const input = { tool, arguments: { id: "1" } };
  const hidden = { ...input, tool: tool.replace("lookup", "delete_record") };
  const ctx = { signal: new AbortController().signal };
  expect(await use!.classify!(hidden)).toBeNull();
  await expect(use!.execute(hidden, ctx as never)).rejects.toThrow("not available");
  expect(await use!.classify!(input)).toBe("read");
  await w.hub.confirmCustomMcpTools(id, { tools: [{ name: "lookup", actionClass: "destructive" }] });
  expect(await use!.classify!(input)).toBe("destructive");
  // The class changed between the decision of the Policy Gate and the call.
  await expect(use!.execute(input, { ...ctx, actionClass: "read" } as never)).rejects.toThrow("changed");
  expect(w.fake.state.mcpCalls).toEqual([]);
  await use!.execute(input, { ...ctx, actionClass: "destructive" } as never);
  expect(w.fake.state.mcpCalls).toMatchObject([{ name: "lookup", arguments: { id: "1" } }]);
});
