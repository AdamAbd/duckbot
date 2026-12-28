import { LOOP_GUARDS, presetPolicy } from "@duckbot/domain";
import { expect, it } from "vite-plus/test";
import { McpProblemError, type McpProblem } from "../mcp/problem";
import { mcpTools, searchMcpTools, type HubPort, type McpTurnTool } from "./builtin";

const tool = (name: string, description = "", inputSchema: unknown = {}): McpTurnTool => ({
  serverId: "mcp_1",
  serverName: "Notes",
  toolName: `mcp_notes_${name}`,
  name,
  description,
  actionClass: "write",
  inputSchema,
});
const find = async (tools: McpTurnTool[], query: string) => {
  const hub = { customMcpToolsForTurn: async () => tools } as unknown as HubPort;
  const [search] = await mcpTools(hub, presetPolicy("ask-for-changes"), { disabledServers: () => [] });
  return (await search!.execute({ query }, {} as never)) as Array<{
    tool: string;
    inputSchema: unknown;
    policy: string;
  }>;
};

it("puts a match in the name before a match in the description", () => {
  const tools = [tool("list", "List each page"), tool("remove", "Remove a user"), tool("create_page", "New")];
  expect(searchMcpTools(tools, "Create a page").map((t) => t.name)).toEqual(["create_page", "list"]);
  expect(searchMcpTools(tools, "mcp_notes_remove").map((t) => t.name)).toEqual(["remove"]);
  // No match: the Model sees which tools there are.
  expect(searchMcpTools(tools, "zzz")).toHaveLength(3);
});

it("keeps the result inside the size limit as correct JSON, and the exact name gives the full schema", async () => {
  const text = "x".repeat(4000);
  const schema = { type: "object", properties: { text: { type: "string", description: text } } };
  const tools = Array.from({ length: 100 }, (_, i) => tool(`page_${i}`, "Long text. ".repeat(200), schema));
  const found = await find(tools, "page");
  expect(found).toHaveLength(20);
  expect(JSON.stringify(found).length).toBeLessThan(LOOP_GUARDS.maxToolOutputChars);
  expect(found[0]).toMatchObject({ policy: "ask", inputSchema: schema });
  expect(found[19]!.inputSchema).toBeNull();
  expect((await find(tools, "mcp_notes_page_77"))[0]).toMatchObject({ tool: "mcp_notes_page_77", inputSchema: schema });
  // Many other tools of the server never take the place of a large schema.
  const large = { ...schema, title: "y".repeat(8000) };
  expect((await find([...tools, tool("big", "", large)], "mcp_notes_big"))[0]).toMatchObject({ inputSchema: large });
});

it("gives the Model the same answer for a server with a problem, and calls it one time", async () => {
  const problem: McpProblem = {
    code: "mcp",
    server: "mcp_1",
    name: "Notes",
    reason: "limit",
    resetsAt: "2026-12-29T10:00:00.000Z",
  };
  let calls = 0;
  const seen: McpProblem[] = [];
  const hub = {
    customMcpToolsForTurn: async () => [tool("list"), tool("remove")],
    customMcpTool: async (name: string) => tool(name.replace("mcp_notes_", "")),
    callCustomMcpTool: async () => {
      calls += 1;
      // Only the message goes through Durable Object RPC.
      throw new Error(new McpProblemError(problem, "The MCP server reached its limit").message);
    },
  } as unknown as HubPort;
  const [, use] = await mcpTools(hub, presetPolicy("ask-for-changes"), {
    disabledServers: () => [],
    onMcpProblem: (p) => void seen.push(p),
  });
  const run = async (name: string) =>
    use!.execute({ tool: name, arguments: {} }, { signal: new AbortController().signal } as never);
  const text = "Notes reached its limit. It works again at 2026-12-29T10:00:00.000Z.";
  await expect(run("mcp_notes_list")).rejects.toThrow(text);
  await expect(run("mcp_notes_remove")).rejects.toThrow(text);
  expect(calls).toBe(1);
  expect(seen).toEqual([problem]);
});
