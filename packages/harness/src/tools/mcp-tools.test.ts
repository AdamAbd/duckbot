import { LOOP_GUARDS, presetPolicy } from "@duckbot/domain";
import { expect, it } from "vite-plus/test";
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
  expect(searchMcpTools(tools, "mcp_notes_remove")[0]!.name).toBe("remove");
  // No match: the Model sees which tools there are.
  expect(searchMcpTools(tools, "zzz")).toHaveLength(3);
});

it("keeps the result inside the size limit as correct JSON, and the exact name gives the full schema", async () => {
  const schema = { type: "object", properties: { text: { type: "string", description: "x".repeat(4000) } } };
  const tools = Array.from({ length: 100 }, (_, i) => tool(`page_${i}`, "Long text. ".repeat(200), schema));
  const found = await find(tools, "page");
  expect(found).toHaveLength(20);
  expect(JSON.stringify(found).length).toBeLessThan(LOOP_GUARDS.maxToolOutputChars);
  expect(found[0]).toMatchObject({ policy: "ask", inputSchema: schema });
  expect(found[19]!.inputSchema).toBeNull();
  expect((await find(tools, "mcp_notes_page_77"))[0]).toMatchObject({ tool: "mcp_notes_page_77", inputSchema: schema });
});
