// @vitest-environment jsdom
import { describe, expect, it } from "vite-plus/test";
import { buildRouteTree, featureRoutes } from "./router";

const Screen = () => null;

describe("SPA entry contract with @duckbot/features", () => {
  it("reads appRoutes when features export them, and ignores bad entries", () => {
    expect(featureRoutes({})).toEqual([]);
    expect(featureRoutes({ appRoutes: "nope" })).toEqual([]);
    const routes = featureRoutes({ appRoutes: [{ path: "/chat", component: Screen }, { path: 1 }, null] });
    expect(routes.map((r) => r.path)).toEqual(["/chat"]);
  });

  it("mounts one route per registry path", () => {
    const tree = buildRouteTree([
      { path: "/", component: Screen },
      { path: "/chat/$bot", component: Screen },
    ]);
    const paths = (tree.children as Array<{ options: { path: string } }>).map((c) => c.options.path);
    expect(paths).toEqual(["/", "/chat/$bot"]);
  });

  it("mounts the real registry, with sign-in, chat, Desk, Tasks, Routines", () => {
    const paths = featureRoutes().map((r) => r.path);
    for (const p of ["/", "/sign-in", "/sign-up", "/chat/$bot", "/desk", "/tasks", "/routines"]) {
      expect(paths).toContain(p);
    }
  });
});
