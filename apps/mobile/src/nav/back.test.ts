import { expect, it } from "vite-plus/test";
import { backPatch as patch } from "./back";

const backPatch = (search: Parameters<typeof patch>[0]) => patch(search, ["settings", "provider", "mcp"]);

it("keeps the underlying Task and Board filters when Settings closes", () => {
  const route = { settings: "apps", mcp: "x", task: "123", view: "board", bot: "duck" };
  const next = { ...route, ...backPatch(route) };
  expect(next).toEqual({ task: "123", view: "board", bot: "duck" });
  expect({ ...next, ...backPatch(next) }).toEqual({ view: "board", bot: "duck" });
  expect(backPatch({ view: "board" })).toBeNull();
});
it("returns one level at a time in a Bot Panel", () => {
  expect(backPatch({ panel: "memory", view: "profile", export: "memory" })).toStrictEqual({ export: undefined });
  expect(backPatch({ panel: "memory", view: "profile" })).toStrictEqual({ view: undefined });
  expect(backPatch({ panel: "policy", mode: "advanced" })).toStrictEqual({ panel: undefined, mode: undefined });
  expect(backPatch({ routine: "id", rbot: "bot" })).toStrictEqual({ routine: undefined, rbot: undefined });
});
