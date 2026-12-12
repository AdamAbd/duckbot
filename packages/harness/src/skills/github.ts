import {
  ActionClass,
  isSkillScript,
  parseSkillFrontmatter,
  skillActionClasses,
  type SkillReview,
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

function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

export function slugify(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 64) || "skill"
  );
}

export async function buildSkillReview(
  input: SkillReviewInput,
  options: SkillSourceOptions & { updatesCommitSha?: string | null; now?: () => number } = {},
): Promise<SkillReviewPayload> {
  const api = (options.apiUrl ?? "https://api.github.com").replace(/\/$/, "");
  const raw = (options.rawUrl ?? "https://raw.githubusercontent.com").replace(/\/$/, "");
  const f = options.fetch ?? ((i, init) => fetch(i, init));
  const headers: Record<string, string> = {
    accept: "application/vnd.github+json",
    "user-agent": "duckbot",
    ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
  };
  const [owner, repo] = input.repo.split("/") as [string, string];
  const get = async (url: string) => {
    const res = await f(url, { headers });
    if (res.status === 404) throw new SkillSourceError("Skill repository or path not found", 404);
    if (!res.ok) throw new SkillSourceError(`GitHub request failed (${res.status})`, 502);
    return res;
  };

  const commit = (await (
    await get(`${api}/repos/${owner}/${repo}/commits/${encodeURIComponent(input.ref ?? "HEAD")}`)
  ).json()) as { sha?: string };
  const sha = commit.sha;
  if (!sha || !/^[0-9a-f]{40}$/.test(sha)) throw new SkillSourceError("GitHub returned no commit SHA", 502);

  const tree = (await (await get(`${api}/repos/${owner}/${repo}/git/trees/${sha}?recursive=1`)).json()) as {
    tree?: Array<{ path: string; type: string; size?: number }>;
  };
  const prefix = input.path ? `${input.path.replace(/^\/+|\/+$/g, "")}/` : "";
  const blobs = (tree.tree ?? []).filter((e) => e.type === "blob" && e.path.startsWith(prefix));
  if (!blobs.some((b) => b.path === `${prefix}SKILL.md`)) {
    throw new SkillSourceError("No SKILL.md in this folder", 400);
  }
  if (blobs.length > SKILL_LIMITS.maxFiles) throw new SkillSourceError("This Skill has too many files", 400);

  const files: Record<string, string> = {};
  const reviewFiles: SkillReview["files"] = [];
  let total = 0;
  let skillMd = "";
  for (const blob of blobs) {
    if ((blob.size ?? 0) > SKILL_LIMITS.maxFileBytes) throw new SkillSourceError(`File too large: ${blob.path}`, 400);
    const res = await get(`${raw}/${owner}/${repo}/${sha}/${blob.path.split("/").map(encodeURIComponent).join("/")}`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.byteLength > SKILL_LIMITS.maxFileBytes) throw new SkillSourceError(`File too large: ${blob.path}`, 400);
    total += bytes.byteLength;
    if (total > SKILL_LIMITS.maxTotalBytes) throw new SkillSourceError("This Skill is too large", 400);
    const rel = blob.path.slice(prefix.length);
    let text: string | null = null;
    try {
      text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes);
    } catch {
      text = null;
    }
    if (rel === "SKILL.md") skillMd = text ?? "";
    files[rel] = toBase64(bytes);
    reviewFiles.push({ path: rel, size: bytes.byteLength, isScript: isSkillScript(rel), content: text });
  }

  const meta = parseSkillFrontmatter(skillMd);
  const declared = (meta["action-classes"] ?? "read")
    .split(",")
    .map((s) => s.trim())
    .filter((s): s is ActionClass => ActionClass.safeParse(s).success);
  const name = (meta.name ?? input.path.split("/").pop() ?? repo).slice(0, 120) || repo;
  const now = options.now ?? Date.now;
  return {
    review: {
      reviewId: `skr_${crypto.randomUUID()}`,
      slug: slugify(name),
      name,
      description: (meta.description ?? "").slice(0, 500),
      source: input.source,
      repo: input.repo,
      path: input.path,
      commitSha: sha,
      files: reviewFiles,
      actionClasses: skillActionClasses(reviewFiles, declared.length > 0 ? declared : ["read"]),
      updatesCommitSha: options.updatesCommitSha ?? null,
      expiresAt: new Date(now() + SKILL_REVIEW_TTL_MS).toISOString(),
    },
    files,
  };
}

/** R2 key prefix of one pinned Skill version. */
export function skillR2Prefix(userId: string, slug: string, sha: string): string {
  return `skills/${userId}/${slug}/${sha}/`;
}

/** Leading `/slug` of a User message (Composer `/` Skill invocation), or null. */
export function skillInvocation(text: string): { slug: string; rest: string } | null {
  const m = /^\/([a-z0-9][a-z0-9-]{0,63})(?:\s+([\s\S]*))?$/i.exec(text.trim());
  if (!m?.[1]) return null;
  return { slug: m[1].toLowerCase(), rest: (m[2] ?? "").trim() };
}
