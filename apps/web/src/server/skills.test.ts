import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import * as github from "../../../../packages/harness/src/skills/github";

const { SkillSourceError } = github;

vi.mock("@duckbot/harness", () => ({
  ...github,
  errorFields: () => ({}),
  logEvent: vi.fn(),
}));

const saveSkillReview = vi.fn();
const findExisting = vi.fn();
const steps: string[] = [];
const r2 = new Map<string, string>();
const kv = new Map<string, string>();
const R2 = {
  get: async (key: string) => {
    const text = r2.get(key);
    return text === undefined ? null : { arrayBuffer: async () => new TextEncoder().encode(text).buffer };
  },
  put: async (key: string, bytes: Uint8Array) => void r2.set(key, new TextDecoder().decode(bytes)),
  list: async ({ prefix }: { prefix: string }) => ({
    objects: [...r2.keys()].filter((key) => key.startsWith(prefix)).map((key) => ({ key })),
    truncated: false,
  }),
  delete: async (keys: string[]) => {
    steps.push("files");
    for (const key of keys) r2.delete(key);
  },
};
const KV = {
  get: async (key: string) => JSON.parse(kv.get(key) ?? "null") as unknown,
  put: async (key: string, value: string) => void kv.set(key, value),
};

vi.mock("./env", () => ({
  env: { GITHUB_API_URL: "", GITHUB_RAW_URL: "", R2, KV },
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
          all: async () => [await findExisting()].filter(Boolean),
        }),
      }),
    }),
    update: () => ({
      set: (values: object) => ({
        where: () => ({
          run: async () => {
            const row = await findExisting();
            findExisting.mockResolvedValue({ ...row, ...values });
          },
        }),
      }),
    }),
    delete: () => ({
      where: () => ({
        run: async () => {
          steps.push("row");
          findExisting.mockResolvedValue(undefined);
        },
      }),
    }),
  },
  schema: {
    skills: { userId: "user_id", slug: "slug", id: "id" },
  },
}));

const { installSkill, listSkillUpdates, readSkillFile, removeSkill, reviewSkill, reviewSkillUpdate } =
  await import("./skills");

const OLD = "b".repeat(40);
const NEW = "a".repeat(40);
const NEWEST = "c".repeat(40);
const manifest = (text: string) => `---\nname: Demo\nversion: 1.3\n---\n${text}`;
const ROW = {
  id: "skl_1",
  userId: "user_1",
  slug: "demo",
  name: "Demo",
  description: "",
  source: "github",
  repo: "acme/skills",
  path: "demo",
  commitSha: OLD,
  r2Prefix: "old/",
  files: [
    { path: "SKILL.md", size: 1, isScript: false },
    { path: "run.sh", size: 1, isScript: true },
  ],
  actionClasses: ["read", "execute"],
  installedAt: new Date(0),
};

/** GitHub with one version of the Skill. */
function upstream(sha: string, files: Record<string, string>) {
  const fetch = vi.fn(async (url: string) => {
    if (url.includes("/commits/")) return Response.json({ sha });
    if (url.includes("/git/trees/"))
      return Response.json({
        tree: Object.keys(files).map((path) => ({ path: `demo/${path}`, type: "blob", size: 9 })),
      });
    return new Response(files[url.split("/demo/")[1]!]);
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

describe("installed Skills", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    kv.clear();
    r2.clear();
    steps.length = 0;
    r2.set("old/SKILL.md", manifest("one")).set("old/run.sh", "echo 1");
    findExisting.mockReset().mockResolvedValue(ROW);
    saveSkillReview.mockReset().mockResolvedValue(undefined);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  const later = (hours: number) => vi.setSystemTime(Date.now() + hours * 3_600_000);

  it("finds an update and asks GitHub one time in 6 hours", async () => {
    const fetch = upstream(NEW, { "SKILL.md": manifest("one"), "run.sh": "echo 2" });
    const update = {
      slug: "demo",
      fromCommitSha: OLD,
      commitSha: NEW,
      version: "1.3",
      changes: [{ path: "run.sh", kind: "changed" }],
    };
    expect(await listSkillUpdates("user_1")).toEqual([update]);
    const calls = fetch.mock.calls.length;
    expect(await listSkillUpdates("user_1")).toEqual([update]);
    expect(fetch).toHaveBeenCalledTimes(calls);
    // The same commit again: one request, no files, and the same update.
    later(7);
    expect(await listSkillUpdates("user_1")).toEqual([update]);
    expect(fetch).toHaveBeenCalledTimes(calls + 1);
  });

  it("shows no update when only other files of the repository changed", async () => {
    upstream(NEW, { "SKILL.md": manifest("one"), "run.sh": "echo 1" });
    expect(await listSkillUpdates("user_1")).toEqual([]);
  });

  it("keeps the Skill and the last answer when GitHub fails, and tries again later", async () => {
    const files = { "SKILL.md": manifest("one"), "run.sh": "echo 2" };
    upstream(NEW, files);
    const found = await listSkillUpdates("user_1");
    later(7);
    const down = vi.fn(async () => {
      throw new TypeError("offline");
    });
    vi.stubGlobal("fetch", down);
    expect(await listSkillUpdates("user_1")).toEqual(found);
    await listSkillUpdates("user_1");
    expect(down).toHaveBeenCalledOnce();
    expect(r2.get("old/run.sh")).toBe("echo 1");
    later(1);
    await listSkillUpdates("user_1");
    expect(down).toHaveBeenCalledTimes(2);
  });

  it("installs the version that the User saw, also when a newer one exists", async () => {
    upstream(NEW, { "SKILL.md": manifest("two") });
    const review = await reviewSkillUpdate("user_1", "demo");
    expect(review.changes).toEqual([
      { path: "SKILL.md", kind: "changed" },
      { path: "run.sh", kind: "removed" },
    ]);
    const payload = saveSkillReview.mock.calls[0]![0];
    const fetch = upstream(NEWEST, { "SKILL.md": manifest("three") });
    const skill = await installSkill("user_1", payload);
    expect(skill?.commitSha).toBe(NEW);
    expect(fetch).not.toHaveBeenCalled();
    expect([...r2.values()]).toEqual([manifest("two")]);
    // The newer version is the next update.
    expect(await listSkillUpdates("user_1")).toMatchObject([{ fromCommitSha: NEW, commitSha: NEWEST }]);
  });

  it("refuses an old review after another update or a removal", async () => {
    upstream(NEW, { "SKILL.md": manifest("two") });
    await reviewSkillUpdate("user_1", "demo");
    const payload = saveSkillReview.mock.calls[0]![0];
    const files = new Map(r2);
    for (const row of [{ ...ROW, commitSha: NEWEST }, undefined]) {
      findExisting.mockResolvedValue(row);
      expect(await installSkill("user_1", payload)).toBeNull();
    }
    expect(r2).toEqual(files);
  });

  it("opens only a file of the Skill, as text", async () => {
    r2.set("old/secret", "no");
    expect(await readSkillFile("user_1", "demo", "run.sh")).toEqual({
      path: "run.sh",
      content: "echo 1",
      truncated: false,
    });
    for (const path of ["secret", "../secret", ""])
      await expect(readSkillFile("user_1", "demo", path)).rejects.toThrow("not found");
  });

  it("removes the Skill before its files, so no Bot finds a Skill without files", async () => {
    expect(await removeSkill("user_1", "demo")).toBe(true);
    expect(steps).toEqual(["row", "files"]);
    expect(r2.size).toBe(0);
  });
});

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
    findExisting.mockResolvedValue({ ...ROW, commitSha: previousSha });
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
