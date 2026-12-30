import type { SkillComparison } from "@duckbot/domain";
import { buildSkillReview, readNewerSkill, skillFileChanges, SkillSourceError } from "@duckbot/harness";
import { diffLines } from "diff";
import { env } from "./env";
import { adminSkill } from "./skill-catalog";

function decode(value: string | undefined) {
  if (!value) return "";
  try {
    const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
      Uint8Array.from(atob(value), (char) => char.charCodeAt(0)),
    );
    return text.includes("\0") ? null : text;
  } catch {
    return null;
  }
}

function changes(before: string | undefined, after: string | undefined) {
  const from = decode(before);
  const to = decode(after);
  if (from === null || to === null) return null;
  // Bound the work for large rewrites. Show both complete files when the line comparison reaches the limit.
  const diff = diffLines(from, to, { maxEditLength: 512 });
  return diff
    ? diff.filter((part) => part.added || part.removed).map((part) => ({ added: !!part.added, text: part.value }))
    : [
        { added: false, text: from },
        { added: true, text: to },
      ];
}

/** Read public source files only. A saved draft always uses its own commit. */
export async function compareSkill(id: string, target: string | null): Promise<SkillComparison | null> {
  const entry = await adminSkill(id);
  if (!entry || entry.status === "draft") return null;
  const draft = target ? await adminSkill(target) : null;
  if (target && (!draft || draft.repo !== entry.repo || draft.path !== entry.path)) return null;
  const options = { apiUrl: env.GITHUB_API_URL || undefined, rawUrl: env.GITHUB_RAW_URL || undefined };
  const source = { source: "github" as const, repo: entry.repo, path: entry.path };
  const after = await readNewerSkill(
    { ...source, ref: draft?.commitSha, expectedCommit: draft?.commitSha },
    { ...options, known: [entry.commitSha] },
  );
  if (!after) return null;
  if (after.review.repo.toLowerCase() !== entry.repo) throw new SkillSourceError("The repository moved.", 409);
  const before = await buildSkillReview(
    { ...source, ref: entry.commitSha, expectedCommit: entry.commitSha },
    { ...options, exactPath: true },
  );
  const files = skillFileChanges(before.files, after.files).map(({ path, kind }) => ({
    path,
    kind,
    chunks: changes(
      kind === "added" ? undefined : before.files[path],
      kind === "removed" ? undefined : after.files[path],
    ),
  }));
  return { commitSha: after.review.commitSha, files };
}
