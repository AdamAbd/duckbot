import { unzipSync } from "fflate";
import {
  ActionClass,
  isSkillScript,
  parseSkillFrontmatter,
  skillActionClasses,
  type SkillFileChange,
  type SkillReview,
  type SkillOrigin,
  type SkillRepository,
  type SkillReviewInput,
} from "@duckbot/domain";

/**
 * Skill install source (harness.md §1 "Skills"): GitHub, or skills.sh (which lists GitHub
 * repositories, so `owner/repo` resolves to GitHub). The review payload holds every file, so the
 * User installs exactly what they reviewed, pinned to one commit SHA.
 */

export const SKILL_LIMITS = { maxFiles: 50, maxFileBytes: 256 * 1024, maxTotalBytes: 1024 * 1024 } as const;
export const SKILL_REVIEW_TTL_MS = 60 * 60_000;

export class SkillSourceError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "SkillSourceError";
  }
}

/** The repository, the branch or tag, or the folder is not on GitHub. */
export class SkillSourceMissingError extends SkillSourceError {
  constructor(message = "Skill repository or path not found") {
    super(message, 404);
  }
}

export interface SkillSourceOptions {
  apiUrl?: string;
  rawUrl?: string;
  fetch?: typeof fetch;
  /** Optional GitHub token (raises rate limits). Never logged. */
  token?: string;
}

export interface SkillReviewPayload {
  review: SkillReview;
  /** Base64 file bytes by path (relative to the Skill folder). */
  files: Record<string, string>;
}

export function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(s);
}

export function slugify(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .slice(0, 65)
      .replace(/^-+/, "")
      .slice(0, 64)
      .replace(/-+$/, "") || "skill"
  );
}

interface TreeEntry {
  path: string;
  type: string;
  size?: number;
}
class RateLimit extends SkillSourceError {}

// GitHub stores the commit SHA in the archive comment. Read only the directory and fetch pinned files separately.
async function archiveIndex(response: Response) {
  const failed = new SkillSourceError("GitHub limited requests. Try again later.", 502);
  if (response.status === 404) throw new SkillSourceMissingError();
  if (!response.ok || !response.body) throw failed;
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > 16 * 1024 * 1024) {
      await reader.cancel();
      throw failed;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  const sha = new TextDecoder().decode(bytes.slice(-40));
  if (!/^[0-9a-f]{40}$/.test(sha) || bytes.at(-42) !== 40 || bytes.at(-41) !== 0) throw failed;
  const entries: TreeEntry[] = [];
  try {
    unzipSync(bytes, {
      filter(file) {
        if (entries.length >= 10000) throw failed;
        if (!file.name.endsWith("/"))
          entries.push({ path: file.name.slice(file.name.indexOf("/") + 1), size: file.originalSize, type: "blob" });
        return false;
      },
    });
  } catch {
    throw failed;
  }
  return { sha, entries };
}

type ReviewOptions = SkillSourceOptions & {
  /** For an installed Skill: only this folder. Without it, a short name can find a folder below another one. */
  exactPath?: boolean;
  now?: () => number;
};

export async function buildSkillReview(
  input: SkillReviewInput,
  options: ReviewOptions = {},
): Promise<SkillReviewPayload> {
  return (await readSource(() => fetchSkillReview(input, options)))!;
}

/** The newest version, or null when its commit is in `known`: then it reads no files. */
export function readNewerSkill(
  input: SkillReviewInput,
  options: SkillSourceOptions & { known: readonly string[] },
): Promise<SkillReviewPayload | null> {
  return readSource(() => fetchSkillReview(input, { ...options, exactPath: true }));
}

/** Compares base64 file bytes by path. */
export function skillFileChanges(
  before: Readonly<Record<string, string>>,
  after: Readonly<Record<string, string>>,
): SkillFileChange[] {
  const has = (files: Readonly<Record<string, string>>, path: string) => Object.hasOwn(files, path);
  return [
    ...Object.keys(after)
      .filter((path) => !has(before, path) || before[path] !== after[path])
      .map((path) => ({ path, kind: has(before, path) ? ("changed" as const) : ("added" as const) })),
    ...Object.keys(before)
      .filter((path) => !has(after, path))
      .map((path) => ({ path, kind: "removed" as const })),
  ];
}

/** Characters of one file that a page shows. */
export const SKILL_TEXT_LIMIT = 64_000;

/** The bytes of a file as text for the page. A binary file has no text. */
export function skillFileText(bytes: Uint8Array): { content: string | null; truncated: boolean } {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes);
  } catch {
    return { content: null, truncated: false };
  }
  if (text.includes("\0")) return { content: null, truncated: false };
  return { content: text.slice(0, SKILL_TEXT_LIMIT), truncated: text.length > SKILL_TEXT_LIMIT };
}

async function readSource<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof SkillSourceError) throw error;
    if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
      throw new SkillSourceError("GitHub took too long to respond. Try the Skill folder link again.", 502);
    }
    throw new SkillSourceError("Could not read this Skill from GitHub. Check the folder link and try again.", 502);
  }
}

/** Read the tree only. The folder identifies a Skill even if two names match. */
export async function listRepositorySkills(
  input: SkillReviewInput,
  options: SkillSourceOptions = {},
): Promise<SkillRepository> {
  return readSource(async () => {
    const { owner, repo, sha, manifests } = (await repositoryTree(input, options))!;
    return { repo: owner + "/" + repo, commitSha: sha, paths: [...manifests].map((prefix) => prefix.slice(0, -1)) };
  });
}

async function repositoryTree(input: SkillReviewInput, options: SkillSourceOptions & { known?: readonly string[] }) {
  const api = (options.apiUrl ?? "https://api.github.com").replace(/\/$/, "");
  const raw = (options.rawUrl ?? "https://raw.githubusercontent.com").replace(/\/$/, "");
  const f = options.fetch ?? ((i, init) => fetch(i, init));
  const headers: Record<string, string> = {
    accept: "application/vnd.github+json",
    "user-agent": "duckbot",
    ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
  };
  let [owner, repo] = input.repo.split("/") as [string, string];
  if ([owner, repo, input.ref].some((part) => part === "." || part === ".."))
    throw new SkillSourceError("Invalid GitHub link", 400);
  const request = (url: string) => f(url, { headers, signal: AbortSignal.timeout(15000) });
  const check = (res: Response) => {
    if (res.status === 403 || res.status === 429) throw new RateLimit("GitHub limited requests. Try again later.", 502);
    if (res.status === 404) throw new SkillSourceError("Skill repository or path not found", 404);
    if (!res.ok) throw new SkillSourceError(`GitHub request failed (${res.status})`, 502);
    return res;
  };
  const get = async (url: string) => check(await request(url));
  // The User must see the repository that the files come from, also when it moved on GitHub.
  const follow = (address: string | null | undefined) => {
    const now = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)(?:\/|$)/.exec(address ?? "");
    if (now && `${now[1]}/${now[2]}`.toLowerCase() !== input.repo.toLowerCase()) [owner, repo] = [now[1]!, now[2]!];
  };

  const givenRef = input.ref && input.ref !== "HEAD" ? input.ref : null;
  const ref = encodeURIComponent(givenRef ?? "HEAD");
  let sha: string;
  let entries: TreeEntry[];
  try {
    const response = await request(`${api}/repos/${owner}/${repo}/commits/${ref}`);
    // GitHub answers 422 for a branch or tag that is not there. Never use another branch instead.
    if (response.status === 422 && givenRef)
      throw new SkillSourceMissingError(`GitHub has no branch or tag "${givenRef}" in ${input.repo}.`);
    if (response.status === 404) throw new SkillSourceMissingError();
    const commit = (await check(response).json()) as { sha: string; html_url?: string };
    sha = commit.sha;
    follow(commit.html_url);
    if (!/^[0-9a-f]{40}$/.test(sha)) throw new SkillSourceError("GitHub returned no commit SHA", 502);
    if (options.known?.includes(sha)) return null;
    const tree = (await (await get(`${api}/repos/${owner}/${repo}/git/trees/${sha}?recursive=1`)).json()) as {
      tree?: TreeEntry[];
      truncated?: boolean;
    };
    if (!Array.isArray(tree.tree) || tree.truncated)
      throw new SkillSourceError("GitHub returned an incomplete file list. Try a smaller Skill repository.", 502);
    entries = tree.tree;
  } catch (error) {
    if (!(error instanceof RateLimit) || options.token || options.apiUrl) throw error;
    // The archive of a repository that moved comes from the old address. Only its page tells the new one.
    const page = await f(`https://github.com/${owner}/${repo}`, {
      method: "HEAD",
      redirect: "manual",
      signal: AbortSignal.timeout(15000),
    });
    if (page.status === 404) throw new SkillSourceMissingError();
    if (page.status >= 300 && page.status < 400) follow(page.headers.get("location"));
    else if (!page.ok) throw error;
    ({ sha, entries } = await archiveIndex(
      await f(`https://codeload.github.com/${owner}/${repo}/zip/${ref}`, {
        // The Worker refuses "error" at this compatibility date. archiveIndex refuses each redirect status.
        redirect: "manual",
        signal: AbortSignal.timeout(20000),
      }),
    ));
    if (options.known?.includes(sha)) return null;
  }
  const manifests = new Set(
    entries
      .filter((e) => e.type === "blob" && (e.path === "SKILL.md" || e.path.endsWith("/SKILL.md")))
      .map((e) => e.path.slice(0, -8)),
  );
  return { owner, repo, sha, givenRef, entries, manifests, get, raw };
}

async function fetchSkillReview(
  input: SkillReviewInput,
  options: ReviewOptions & { known?: readonly string[] },
): Promise<SkillReviewPayload | null> {
  const tree = await repositoryTree(input, options);
  if (!tree) return null;
  const { owner, repo, sha, givenRef, entries, manifests: folders, get, raw } = tree;
  if (
    input.expectedCommit &&
    (sha !== input.expectedCommit || input.repo.toLowerCase() !== (owner + "/" + repo).toLowerCase())
  )
    throw new SkillSourceError("This repository changed. Find its Skills again.", 409);
  const path = input.path.replace(/^\/+|\/+$/g, "");
  let prefix = path ? path + "/" : "";
  const manifests = [...folders].filter(Boolean);
  if (!options.exactPath && !input.expectedCommit && !folders.has(prefix) && (!path || !path.includes("/"))) {
    const name = (path || repo).toLowerCase();
    const matches = manifests.filter((p) => p.toLowerCase().endsWith("/" + name + "/"));
    const standard = matches.find((p) => p.toLowerCase() === "skills/" + name + "/");
    if (standard) prefix = standard;
    else if (matches.length === 1) prefix = matches[0]!;
    else if (!path && manifests.length === 1) prefix = manifests[0]!;
    else if ((!path && manifests.length > 1) || matches.length > 1)
      throw new SkillSourceError(
        "This repository has multiple Skills. Paste the GitHub folder link for one Skill.",
        400,
      );
  }
  // A nested Skill owns its subtree, even when the repository root has a manifest.
  const blobs = entries.filter((e) => {
    if (e.type !== "blob" || !e.path.startsWith(prefix)) return false;
    for (let i = e.path.indexOf("/", prefix.length); i >= 0; i = e.path.indexOf("/", i + 1)) {
      if (folders.has(e.path.slice(0, i + 1))) return false;
    }
    return true;
  });
  if (!blobs.some((b) => b.path === `${prefix}SKILL.md`)) {
    if (options.exactPath) throw new SkillSourceMissingError();
    throw new SkillSourceError("No SKILL.md in this folder", 400);
  }
  if (blobs.length > SKILL_LIMITS.maxFiles) throw new SkillSourceError("This Skill has too many files", 400);

  const files = new Map<string, Uint8Array>();
  let total = 0;
  for (const blob of blobs) {
    if (blob.path.includes("\\") || blob.path.split("/").some((part) => !part || part === ".." || part === "."))
      throw new SkillSourceError("Invalid Skill path", 400);
    if ((blob.size ?? 0) > SKILL_LIMITS.maxFileBytes) throw new SkillSourceError(`File too large: ${blob.path}`, 400);
    const res = await get(`${raw}/${owner}/${repo}/${sha}/${blob.path.split("/").map(encodeURIComponent).join("/")}`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.byteLength > SKILL_LIMITS.maxFileBytes) throw new SkillSourceError(`File too large: ${blob.path}`, 400);
    total += bytes.byteLength;
    if (total > SKILL_LIMITS.maxTotalBytes) throw new SkillSourceError("This Skill is too large", 400);
    const rel = blob.path.slice(prefix.length);
    files.set(rel, bytes);
  }
  return makeReview(
    files,
    { source: input.source, repo: `${owner}/${repo}`, path: prefix.slice(0, -1), ref: givenRef, commitSha: sha },
    prefix.slice(0, -1).split("/").pop() || repo,
    options.now,
  );
}

export function makeReview(
  files: Map<string, Uint8Array>,
  origin: SkillOrigin & { commitSha: string },
  fallback: string,
  now = Date.now,
): SkillReviewPayload {
  const reviewFiles: SkillReview["files"] = [];
  let skillMd = "";
  for (const [rel, bytes] of files) {
    let text: string | null = null;
    try {
      text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes);
    } catch {
      text = null;
    }
    if (rel === "SKILL.md") skillMd = text ?? "";
    reviewFiles.push({ path: rel, size: bytes.byteLength, isScript: isSkillScript(rel), content: text });
  }

  const meta = parseSkillFrontmatter(skillMd);
  const declared = (meta["action-classes"] ?? "read")
    .split(",")
    .map((s) => s.trim())
    .filter((s): s is ActionClass => ActionClass.safeParse(s).success);
  const name = (meta.name || fallback).slice(0, 120);
  return {
    review: {
      reviewId: `skr_${crypto.randomUUID()}`,
      slug: slugify(name),
      name,
      description: (meta.description ?? "").slice(0, 500),
      ...origin,
      files: reviewFiles,
      actionClasses: skillActionClasses(reviewFiles, declared.length > 0 ? declared : ["read"]),
      updatesCommitSha: null,
      replacesSource: null,
      changes: null,
      expiresAt: new Date(now() + SKILL_REVIEW_TTL_MS).toISOString(),
    },
    files: Object.fromEntries([...files].map(([path, bytes]) => [path, toBase64(bytes)])),
  };
}

/** A new R2 key prefix for one installation. The same commit can come from another folder or repository. */
export function skillR2Prefix(userId: string, slug: string, sha: string): string {
  return `skills/${userId}/${slug}/${sha}-${crypto.randomUUID()}/`;
}

/** Leading `/slug` of a User message (Composer `/` Skill invocation), or null. */
export function skillInvocation(text: string): { slug: string; rest: string } | null {
  const m = /^\/([a-z0-9][a-z0-9-]{0,63})(?:\s+([\s\S]*))?$/i.exec(text.trim());
  if (!m?.[1]) return null;
  return { slug: m[1].toLowerCase(), rest: (m[2] ?? "").trim() };
}
