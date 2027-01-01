import { expect, it, vi } from "vite-plus/test";
import { hubStub } from "./bots";

const requests = vi.hoisted(() => [] as string[]);
vi.mock("./env", () => {
  const stub = {
    __unsafe_ensureInitialized: async () => requests.push("start"),
    listDesk: async () => requests.push("listDesk"),
  };
  return { env: { UserHub: { idFromName: String, get: () => stub, getByName: () => stub } } };
});
// Use the installed routing implementation without loading the Workers runtime.
vi.mock("agents", () => import("../../node_modules/agents/dist/agent-routing.js"));

it("sends only the requested RPC to the hub", async () => {
  await (await hubStub("user")).listDesk();
  expect(requests).toEqual(["listDesk"]);
});
