import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { buildSkillReview, skillR2Prefix, SkillSourceError } from "../../../../packages/harness/src/skills/github";

vi.mock("@duckbot/harness", () => ({
  buildSkillReview,
  skillR2Prefix,
  SkillSourceError,
  logEvent: vi.fn(),
}));

const saveSkillReview = vi.fn();
const findExisting = vi.fn();

vi.mock("./env", () => ({
  env: { GITHUB_API_URL: "", GITHUB_RAW_URL: "", R2: {} },
}));

vi.mock("./bots", () => ({
  NotFoundError: class NotFoundError extends Error {},
  hubStub: vi.fn(async () => ({ saveSkillReview })),
}));

vi.mock("./db", () => ({
  db: {
    select: () => ({
      from: () => ({
        where: () => ({
          get: () => findExisting(),
        }),
      }),
    }),
  },
  schema: {
    skills: { userId: "user_id", slug: "slug", id: "id" },
  },
}));

const { reviewSkill } = await import("./skills");

describe("reviewSkill", () => {
  beforeEach(() => {
    saveSkillReview.mockReset().mockResolvedValue(undefined);
    findExisting.mockReset().mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("converts upstream fetch TypeErrors into SkillSourceError instead of leaking HTTP 500", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Redirection is not allowed");
      }),
    );

    await expect(reviewSkill("user_1", { source: "github", repo: "acme/skills", path: "demo" })).rejects.toBeInstanceOf(
      SkillSourceError,
    );
    expect(saveSkillReview).not.toHaveBeenCalled();
  });

  it("saves the reviewed Skill payload and records updatesCommitSha when already installed", async () => {
    const sha = "a".repeat(40);
    const previousSha = "b".repeat(40);
    findExisting.mockResolvedValue({ commitSha: previousSha });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        if (url.includes("/commits/")) return Response.json({ sha });
        if (url.includes("/git/trees/")) {
          return Response.json({
            tree: [{ path: "demo/SKILL.md", type: "blob", size: 42 }],
          });
        }
        return new Response("---\nname: Demo\ndescription: A demo skill\n---\nHello");
      }),
    );

    const review = await reviewSkill("user_1", { source: "github", repo: "acme/skills", path: "demo" });
    expect(review.slug).toBe("demo");
    expect(review.commitSha).toBe(sha);
    expect(review.updatesCommitSha).toBe(previousSha);
    expect(saveSkillReview).toHaveBeenCalledOnce();
  });
});

describe("cloudflare.config.ts production guard", () => {
  const originalPublicUrl = process.env.DUCKBOT_PUBLIC_URL;

  afterEach(() => {
    if (originalPublicUrl === undefined) delete process.env.DUCKBOT_PUBLIC_URL;
    else process.env.DUCKBOT_PUBLIC_URL = originalPublicUrl;
  });

  it("fails fast in production when DUCKBOT_PUBLIC_URL is empty", async () => {
    delete process.env.DUCKBOT_PUBLIC_URL;
    const mod = await import("../../cloudflare.config.ts");
    const configFn = mod.default as unknown as (ctx: { mode: string }) => {
      worker: { observability: { traces?: { enabled: boolean } } };
    };
    expect(() => configFn({ mode: "production" })).toThrow(/DUCKBOT_PUBLIC_URL/);
    expect(() => configFn({ mode: "development" })).not.toThrow();

    process.env.DUCKBOT_PUBLIC_URL = "https://duckbot.example.com";
    const prod = configFn({ mode: "production" });
    expect(prod.worker.observability.traces?.enabled).toBe(true);
  });
});
