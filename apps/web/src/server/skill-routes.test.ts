import { createMemoryHistory, createRootRoute, createRouter, type AnyRoute } from "@tanstack/react-router";
import { beforeEach, expect, it, vi } from "vite-plus/test";

const skills = {
  checkSkills: vi.fn(),
  installSkill: vi.fn(),
  listSkills: vi.fn(),
  readSkillFile: vi.fn(async (_user: string, slug: string) => ({ slug })),
  removeSkill: vi.fn(async (_user: string, _slug: string) => true),
  reviewSkill: vi.fn(async () => ({ reviewed: "link" })),
  reviewSkillUpdate: vi.fn(async (_user: string, slug: string) => ({ slug })),
};
vi.mock("#/server/skills", () => skills);
vi.mock("#/server/bots", () => ({ hubStub: vi.fn() }));
vi.mock("#/server/http", () => ({
  apiError: (code: string) => Response.json({ code }, { status: 404 }),
  json: (body: unknown) => Response.json(body),
  readLimited: (request: Request) => request.arrayBuffer(),
  parseBody: (request: Request) => request.json(),
  preflight: () => new Response(null, { status: 204 }),
  withUser: (_request: Request, _route: string, run: (s: { userId: string }) => unknown) => run({ userId: "user_1" }),
}));

const [list, one, review, file, reviewUpdate] = (
  await Promise.all([
    import("../routes/api/skills"),
    import("../routes/api/skills.$slug"),
    import("../routes/api/skills.review"),
    import("../routes/api/skills.$slug.file"),
    import("../routes/api/skills.$slug.review-update"),
  ])
).map((m) => m.Route as unknown as AnyRoute) as [AnyRoute, AnyRoute, AnyRoute, AnyRoute, AnyRoute];

/** The same tree as `routeTree.gen.ts`, which also loads every page. */
const root = createRootRoute();
const at = (route: AnyRoute, path: string, parent: AnyRoute) =>
  route.update({ id: path, path, getParentRoute: () => parent } as never);
at(list, "/api/skills", root);
at(one, "/$slug", list);
at(review, "/review", list);
at(file, "/file", one);
at(reviewUpdate, "/review-update", one);
one.addChildren([file, reviewUpdate]);
list.addChildren([one, review]);
const router = createRouter({ routeTree: root.addChildren([list]), history: createMemoryHistory() });

type Handler = (ctx: { request: Request; params: Record<string, string> }) => Promise<Response>;

/** TanStack Start gives a request to the handler of the route that matches, or shows the application. */
async function send(method: string, path: string, body?: unknown): Promise<unknown> {
  const request = new Request(`https://duckbot.test${path}`, { method, body: body ? JSON.stringify(body) : undefined });
  const [, params, found] = router.getMatchedRoutes(new URL(request.url).pathname);
  const options = found?.options as { server?: { handlers: Record<string, Handler> } } | undefined;
  const handler = options?.server?.handlers[method];
  return handler ? (await handler({ request, params })).json() : "the application";
}

beforeEach(() => vi.clearAllMocks());

it.each(["review", "updates", "file", "weekly-review"])("opens, updates and removes a Skill named %s", async (slug) => {
  expect(await send("GET", `/api/skills/${slug}/file?path=SKILL.md`)).toEqual({ slug });
  expect(await send("POST", `/api/skills/${slug}/review-update`)).toEqual({ slug });
  expect(await send("DELETE", `/api/skills/${slug}`)).toEqual({ ok: true });
  expect(skills.removeSkill).toHaveBeenCalledExactlyOnceWith("user_1", slug);
});

it("still reviews a link at the address that installed apps use", async () => {
  expect(await send("POST", "/api/skills/review", { repo: "acme/skills" })).toEqual({ reviewed: "link" });
});
