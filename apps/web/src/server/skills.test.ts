import { SkillChecks, SkillReviewRequest } from "@duckbot/domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { reviewUpload } from "../../../../packages/harness/src/skills/upload";
import * as github from "../../../../packages/harness/src/skills/github";

const { SkillSourceError } = github;

vi.mock("@duckbot/harness", () => ({
  ...github,
  skillStopReason: async () => null,
  reviewUpload,
  errorFields: () => ({}),
  logEvent: vi.fn(),
}));

const catalogVersion = vi.fn();
const publishedSkill = vi.fn();
const catalogUpdate = vi.fn();
vi.mock("./skill-catalog", () => ({ catalogVersion, publishedSkill, catalogUpdate }));

const saveSkillReview = vi.fn();
const getSettings = vi.fn();
const makeSkill = vi.fn();
const botStub = vi.fn(async () => ({ makeSkill }));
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
  botBySlug: async () => ({ bot: { name: "Other" }, stub: { makeSkill, getSettings } }),
  botStub,
  chiefOfStaff: async () => ({ id: "chief_id", role: "chief-of-staff", name: "Quill" }),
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
            return { meta: { changes: 1 } };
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

const {
  checkSkills,
  installSkill,
  listSkillUpdates,
  readSkillFile,
  readSkillForShare,
  removeSkill,
  reviewSkill,
  reviewSkillUpdate,
} = await import("./skills");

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
  ref: null as string | null,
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

/** GitHub with some versions: `owner/repo@ref`. It answers as GitHub does for a repository or a ref that is absent. */
function fakeGitHub(versions: Record<string, { sha: string; files: Record<string, string>; repo?: string }>) {
  const refs: string[] = [];
  const fetch = vi.fn(async (url: string) => {
    const commit = /\/repos\/([^/]+\/[^/]+)\/commits\/(.+)$/.exec(url);
    if (commit) {
      const [, repo, ref] = commit as unknown as [string, string, string];
      refs.push(decodeURIComponent(ref));
      const found = versions[`${repo}@${decodeURIComponent(ref)}`];
      if (found)
        return Response.json({
          sha: found.sha,
          html_url: `https://github.com/${found.repo ?? repo}/commit/${found.sha}`,
        });
      const known = Object.keys(versions).some((key) => key.startsWith(`${repo}@`));
      return Response.json({ message: "No commit found" }, { status: known ? 422 : 404 });
    }
    const version = Object.values(versions).find((v) => url.includes(v.sha))!;
    if (url.includes("/git/trees/"))
      return Response.json({
        tree: Object.keys(version.files).map((path) => ({ path, type: "blob", size: 9 })),
      });
    return new Response(version.files[url.split(`/${version.sha}/`)[1]!]);
  });
  vi.stubGlobal("fetch", fetch);
  return { fetch, refs };
}

describe("installed Skills", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    catalogVersion.mockReset().mockResolvedValue(null);
    publishedSkill.mockReset().mockResolvedValue(null);
    catalogUpdate.mockReset();
    kv.clear();
    r2.clear();
    steps.length = 0;
    r2.set("old/SKILL.md", manifest("one")).set("old/run.sh", "echo 1");
    findExisting.mockReset().mockResolvedValue(ROW);
    saveSkillReview.mockReset().mockResolvedValue(true);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  it("offers and reviews only the published version even when HEAD moves", async () => {
    const { refs } = fakeGitHub({
      ["acme/skills@" + NEW]: { sha: NEW, files: { "demo/SKILL.md": manifest("safe") } },
      "acme/skills@HEAD": { sha: NEWEST, files: { "demo/SKILL.md": manifest("unpublished") } },
    });
    const entry = { id: "pin", repo: ROW.repo, path: ROW.path, commitSha: NEW, checks: [] };
    catalogUpdate.mockResolvedValue(entry);
    expect(await listSkillUpdates("user_1")).toMatchObject([{ commitSha: NEW }]);
    expect(await reviewSkillUpdate("user_1", "demo")).toMatchObject({ commitSha: NEW, catalog: entry, ref: null });
    expect(refs).toEqual([NEW, NEW]);
    catalogUpdate.mockResolvedValue(null);
    expect(await listSkillUpdates("user_1")).toEqual([]);
    await expect(reviewSkillUpdate("user_1", "demo")).rejects.toThrow(/catalog/i);
  });

  it("can offer a safe commit with the same files as the stopped commit", async () => {
    catalogUpdate.mockResolvedValue({ commitSha: NEW });
    upstream(NEW, { "SKILL.md": manifest("one"), "run.sh": "echo 1" });
    const response = SkillChecks.parse(await checkSkills("user_1"));
    expect(response.updates).toMatchObject([{ commitSha: NEW, changes: [] }]);
  });

  it("stops an update when the fixed version fails a check after review", async () => {
    upstream(NEW, { "SKILL.md": manifest("changed") });
    const review = await reviewSkillUpdate("user_1", "demo");
    catalogVersion.mockResolvedValue({
      checks: [{ name: "Socket", date: "2026-12-25", result: "fail", reason: "Unsafe script" }],
    });
    await expect(installSkill("user_1", saveSkillReview.mock.calls[0]![0])).rejects.toThrow(/safety check/i);
    expect(catalogVersion).toHaveBeenLastCalledWith(
      expect.objectContaining({ repo: ROW.repo, path: "demo", commitSha: NEW }),
    );
    expect(review.checks).toEqual([]);
    expect(r2.size).toBe(2);
  });

  it("reads full file text for the share check and rejects incomplete installations", async () => {
    const script = " ".repeat(70_000) + "echo user@example.test";
    r2.set("old/run.sh", script);
    r2.set("old/docs.txt", "notes");
    const files = [
      { path: "SKILL.md", size: manifest("one").length, isScript: false },
      { path: "run.sh", size: script.length, isScript: true },
      { path: "docs.txt", size: 5, isScript: false },
    ];
    const row = { r2Prefix: "old/", files };
    expect(await readSkillForShare(row)).toEqual({
      manifest: manifest("one"),
      additionalText: ["run.sh", script, "docs.txt", "notes"],
    });
    r2.delete("old/docs.txt");
    expect((await readSkillForShare(row)).additionalText).toBeNull();
    r2.set("old/docs.txt", "no");
    expect((await readSkillForShare(row)).additionalText).toBeNull();
    r2.delete("old/SKILL.md");
    expect((await readSkillForShare(row)).manifest).toBeNull();
  });

  it("uses the Chief of Staff even when the request selects another Bot", async () => {
    makeSkill.mockResolvedValue(null);
    await expect(reviewSkill("user_1", { source: "bot", bot: "other", task: "Write a report" })).rejects.toThrow(
      "safe Skill",
    );
    expect(botStub).toHaveBeenCalledWith("user_1", "chief_id");
    expect(makeSkill).toHaveBeenCalledWith("Write a report", "Quill");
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

  const same = { "demo/SKILL.md": manifest("one"), "demo/run.sh": "echo 1" };
  const other = { "demo/SKILL.md": manifest("two") };
  const lastPayload = () => saveSkillReview.mock.calls.at(-1)![0];

  it("uses the published commit and checks for a catalog install and rejects stale selections", async () => {
    const checks = [{ name: "Socket", result: "warn", date: "2026-12-22", reason: "Reads outside the folder" }];
    const entry = { id: "cat_1", slug: "demo", repo: ROW.repo, path: ROW.path, commitSha: NEW, checks };
    publishedSkill.mockResolvedValue(entry);
    catalogVersion.mockResolvedValue(entry);
    const { refs } = fakeGitHub({ [`acme/skills@${NEW}`]: { sha: NEW, files: other } });
    const input = SkillReviewRequest.parse({ source: "catalog", id: entry.id, expectedCommit: NEW });
    await expect(reviewSkill("user_1", input)).resolves.toMatchObject({ catalog: entry, checks });
    expect(refs).toEqual([NEW]);
    await expect(installSkill("user_1", lastPayload())).resolves.toMatchObject({ commitSha: NEW });
    publishedSkill.mockResolvedValue({ ...entry, commitSha: NEWEST });
    await expect(reviewSkill("user_1", input)).rejects.toThrow();
    expect(refs).toEqual([NEW]);
  });

  it("shows a failed result for an exact GitHub pin and never enables a blocked copy", async () => {
    const checks = [{ name: "Snyk", result: "fail", date: "2026-12-22" }];
    catalogVersion.mockResolvedValue({ checks });
    upstream(OLD, { "SKILL.md": manifest("one") });
    await expect(reviewSkill("user_1", { source: "github", repo: ROW.repo, path: ROW.path })).resolves.toMatchObject({
      checks,
    });
    await expect(installSkill("user_1", lastPayload(), false, true)).rejects.toThrow(/safety check/i);
  });

  it("fails closed when the results cannot be read", async () => {
    upstream(NEW, { "SKILL.md": manifest("two") });
    await reviewSkillUpdate("user_1", ROW.slug);
    catalogVersion.mockRejectedValue(new Error("offline"));
    await expect(installSkill("user_1", lastPayload())).rejects.toThrow(/safety checks/i);
    expect(r2.size).toBe(2);
  });

  it("keeps the pending slug of a renamed Skill only for the exact source and commit of the Bot Copy", async () => {
    const files = { "demo/SKILL.md": manifest("two").replace("name: Demo", "name: New name") };
    fakeGitHub({ [`acme/skills@${NEW}`]: { sha: NEW, files } });
    const pin = { source: "github" as const, repo: ROW.repo, path: ROW.path, slug: ROW.slug, commitSha: NEW };
    const input = SkillReviewRequest.parse({
      source: pin.source,
      repo: pin.repo,
      path: pin.path,
      ref: NEW,
      expectedCommit: NEW,
      copy: { bot: "copy", slug: pin.slug },
    });
    for (const change of [
      { source: "skills.sh" },
      { repo: "fork/skills" },
      { path: "other" },
      { commitSha: OLD },
      { slug: "another" },
    ]) {
      getSettings.mockResolvedValue({ copy: { skills: [{ ...pin, ...change }] } });
      await expect(reviewSkill("user_1", input)).rejects.toMatchObject({ status: 409 });
    }
    expect(saveSkillReview).not.toHaveBeenCalled();
    getSettings.mockResolvedValue({ copy: { skills: [pin] } });
    const review = await reviewSkill("user_1", input);
    expect(review).toMatchObject({ name: "New name", slug: "demo", updatesCommitSha: OLD });
    expect(lastPayload().review.slug).toBe("demo");
    findExisting.mockResolvedValue({ ...ROW, commitSha: NEW });
    expect(await installSkill("user_1", lastPayload(), false, true)).toMatchObject({ slug: "demo", commitSha: NEW });
  });

  it("reviews the pinned update of a Bot Copy and keeps the installed Skill until an explicit change", async () => {
    fakeGitHub({ [`acme/skills@${NEW}`]: { sha: NEW, files: other } });
    const input = { source: "github" as const, repo: ROW.repo, path: ROW.path, ref: NEW, expectedCommit: NEW };
    const files = new Map(r2);
    const review = await reviewSkill("user_1", input);
    expect(review).toMatchObject({ commitSha: NEW, updatesCommitSha: OLD, actionClasses: ["read"] });
    expect(await installSkill("user_1", lastPayload(), false, true)).toBeNull();
    expect(r2).toEqual(files);
    expect((await reviewSkill("user_1", input)).updatesCommitSha).toBe(OLD);
    expect(await installSkill("user_1", lastPayload(), true)).toMatchObject({ commitSha: NEW });
    await reviewSkill("user_1", input);
    expect(await installSkill("user_1", lastPayload(), false, true)).toMatchObject({ commitSha: NEW });
  });

  it("keeps an upload private and requires confirmation to replace a repository Skill", async () => {
    const fetch = upstream(NEW, {});
    const review = await reviewSkill("user_1", {
      source: "upload",
      files: [{ path: "SKILL.md", data: btoa(manifest("private")) }],
    });
    expect(review.replacesSource).toMatchObject({ source: "github" });
    await expect(installSkill("user_1", lastPayload())).rejects.toThrow("different source");
    expect(await installSkill("user_1", lastPayload(), true)).toMatchObject({ source: "upload" });
    expect(await checkSkills("user_1")).toEqual({ updates: [], missing: [] });
    await expect(reviewSkillUpdate("user_1", "demo")).rejects.toThrow("Upload the files again");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("saves no review or files for an invalid upload", async () => {
    const before = new Map(r2);
    await expect(
      reviewSkill("user_1", { source: "upload", files: [{ path: "../SKILL.md", data: "" }] }),
    ).rejects.toThrow("inside");
    expect(saveSkillReview).not.toHaveBeenCalled();
    expect(r2).toEqual(before);
  });
  it("looks for updates on the branch or tag of the Skill", async () => {
    findExisting.mockResolvedValue({ ...ROW, ref: "release/v1" });
    const { refs } = fakeGitHub({
      "acme/skills@HEAD": { sha: NEW, files: other },
      "acme/skills@release/v1": { sha: NEWEST, files: same },
    });
    expect(await listSkillUpdates("user_1")).toEqual([]);
    expect(await reviewSkillUpdate("user_1", "demo")).toMatchObject({ commitSha: NEWEST, ref: "release/v1" });
    expect(new Set(refs)).toEqual(new Set(["release/v1"]));
  });

  it("uses the default branch for a Skill without a saved branch or tag", async () => {
    const { refs } = fakeGitHub({ "acme/skills@HEAD": { sha: NEW, files: other } });
    expect(await listSkillUpdates("user_1")).toMatchObject([{ commitSha: NEW }]);
    expect(await reviewSkillUpdate("user_1", "demo")).toMatchObject({ ref: null, replacesSource: null });
    expect(refs).toEqual(["HEAD", "HEAD"]);
  });

  it("saves the branch or tag of the link", async () => {
    findExisting.mockResolvedValue({ ...ROW, ref: "v1" });
    fakeGitHub({ "acme/skills@v1": { sha: NEW, files: other } });
    await reviewSkill("user_1", { source: "github", repo: "acme/skills", path: "demo", ref: "v1" });
    expect(await installSkill("user_1", lastPayload())).toMatchObject({ commitSha: NEW, ref: "v1" });
  });

  it.each([
    ["another repository", { repo: "evil/skills", path: "demo" }, { ...ROW }],
    ["another branch", { repo: "acme/skills", path: "demo", ref: "beta" }, { ...ROW }],
    ["the default branch", { repo: "acme/skills", path: "demo" }, { ...ROW, ref: "v1" }],
    ["another folder", { repo: "acme/skills", path: "more/demo" }, { ...ROW }],
  ])("installs from %s only after the User confirms the new source", async (_, input, row) => {
    findExisting.mockResolvedValue(row);
    const version = { sha: NEW, files: { ...other, "more/demo/SKILL.md": manifest("three") } };
    fakeGitHub({ "evil/skills@HEAD": version, "acme/skills@beta": version, "acme/skills@HEAD": version });
    const review = await reviewSkill("user_1", { source: "github", ...input });
    expect(review.replacesSource).toEqual({ source: "github", repo: "acme/skills", path: "demo", ref: row.ref });
    const before = new Map(r2);
    await expect(installSkill("user_1", lastPayload())).rejects.toMatchObject({
      name: "SkillSourceError",
      status: 400,
    });
    expect(r2).toEqual(before);
    expect(await installSkill("user_1", lastPayload(), true)).toMatchObject({ repo: input.repo, path: input.path });
  });

  it("keeps the installed files until the new ones are complete, also at the same commit", async () => {
    const files = { "demo/SKILL.md": manifest("one"), "more/demo/SKILL.md": manifest("two") };
    fakeGitHub({ "acme/skills@HEAD": { sha: NEW, files } });
    await reviewSkillUpdate("user_1", "demo");
    await installSkill("user_1", lastPayload());
    const installed = new Map(r2);
    await reviewSkill("user_1", { source: "github", repo: "acme/skills", path: "more/demo" });
    const put = vi.spyOn(R2, "put").mockRejectedValueOnce(new Error("offline"));
    await expect(installSkill("user_1", lastPayload(), true)).rejects.toThrow("offline");
    put.mockRestore();
    expect(r2).toEqual(installed);
    await installSkill("user_1", lastPayload(), true);
    expect([...r2.values()]).toEqual([manifest("two")]);
    expect([...r2.keys()]).not.toEqual([...installed.keys()]);
  });

  it("refuses a review when the source of the installed Skill changed after it, also at the same commit", async () => {
    fakeGitHub({ "acme/skills@HEAD": { sha: NEW, files: other } });
    await reviewSkillUpdate("user_1", "demo");
    for (const commitSha of [OLD, NEW]) {
      findExisting.mockResolvedValue({ ...ROW, commitSha, repo: "fork/skills" });
      expect(await installSkill("user_1", lastPayload(), true)).toBeNull();
    }
  });

  it("refuses a review from before Duck Bot saved the branch", async () => {
    fakeGitHub({ "acme/skills@HEAD": { sha: NEW, files: other } });
    await reviewSkillUpdate("user_1", "demo");
    const { ref: _ref, replacesSource: _replaces, ...review } = lastPayload().review;
    expect(await installSkill("user_1", { ...lastPayload(), review })).toBeNull();
  });

  it("shows a repository that moved as a new source", async () => {
    fakeGitHub({ "acme/skills@HEAD": { sha: NEW, files: other, repo: "newowner/skills" } });
    const review = await reviewSkillUpdate("user_1", "demo");
    expect(review.repo).toBe("newowner/skills");
    expect(review.replacesSource?.repo).toBe("acme/skills");
    // A different case is the same repository.
    fakeGitHub({ "acme/skills@HEAD": { sha: NEW, files: other, repo: "Acme/Skills" } });
    expect((await reviewSkillUpdate("user_1", "demo")).replacesSource).toBeNull();
  });

  it("says that the source is gone, never uses the default branch, and finds the update when it is back", async () => {
    findExisting.mockResolvedValue({ ...ROW, ref: "v1" });
    const all = { "acme/skills@HEAD": { sha: NEWEST, files: same }, "acme/skills@v1": { sha: NEW, files: other } };
    fakeGitHub(all);
    const found = await checkSkills("user_1");
    expect(found).toMatchObject({ updates: [{ commitSha: NEW }], missing: [] });
    later(7);
    const { refs } = fakeGitHub({ "acme/skills@HEAD": all["acme/skills@HEAD"] });
    const gone = { updates: [], missing: [{ slug: "demo", fromCommitSha: OLD }] };
    expect(await checkSkills("user_1")).toEqual(gone);
    expect(await checkSkills("user_1")).toEqual(gone);
    await expect(reviewSkillUpdate("user_1", "demo")).rejects.toMatchObject({ status: 404 });
    expect(refs).toEqual(["v1", "v1"]);
    expect(r2.get("old/run.sh")).toBe("echo 1");
    later(1);
    fakeGitHub(all);
    expect(await checkSkills("user_1")).toEqual(found);
  });

  it("does not take a folder with the same name for a folder that is gone", async () => {
    fakeGitHub({ "acme/skills@HEAD": { sha: NEW, files: { "other/demo/SKILL.md": manifest("two") } } });
    expect((await checkSkills("user_1")).missing).toHaveLength(1);
    await expect(reviewSkillUpdate("user_1", "demo")).rejects.toMatchObject({ status: 404 });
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
    saveSkillReview.mockReset().mockResolvedValue(true);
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
    expect(prod.worker.observability).toMatchObject({
      enabled: true,
      redactQueryString: true,
      logs: { enabled: true, headSamplingRate: 1 },
      traces: { enabled: true, headSamplingRate: 0.05 },
    });
  });
});
