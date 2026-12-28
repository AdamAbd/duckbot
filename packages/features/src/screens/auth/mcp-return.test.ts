import { parseMcpAppCallback } from "@duckbot/data";
import { expect, it } from "vite-plus/test";
import { mcpAppCallback } from "./mcp-return";

const id = "11111111-1111-4111-8111-111111111111";
const state = `app.${id}.${"s".repeat(43)}`;

it("opens only Duck Bot, and drops each other field", () => {
  const link = mcpAppCallback(`#state=${state}&code=c%261&iss=https%3A%2F%2Fauth.example.com&next=https://other.test`);
  expect(link).toBe(`duckbot://mcp/callback?state=${state}&code=c%261&iss=https%3A%2F%2Fauth.example.com`);
  expect(parseMcpAppCallback(link!)).toEqual({ state, code: "c&1", iss: "https://auth.example.com" });
});

it("opens nothing after a failure, for a changed state, and for a sign-in of the web", () => {
  for (const fragment of ["", "#failed", "#code=c1", "#state=app.x.y&code=c1", `#state=web.${id}.${"s".repeat(43)}`])
    expect(mcpAppCallback(fragment), fragment).toBeNull();
});

it("reads no other link as the answer of an MCP sign-in", () => {
  for (const link of [
    `duckbot://auth/callback?state=${state}`,
    `duckbot://mcp/callback.other?state=${state}`,
    `https://other.test/?duckbot://mcp/callback?state=${state}`,
    "duckbot://mcp/callback?code=c1",
  ])
    expect(parseMcpAppCallback(link), link).toBeNull();
});
