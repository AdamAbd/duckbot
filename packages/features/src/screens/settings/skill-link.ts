import { SkillReviewInput } from "@duckbot/domain";

/**
 * Parse what people paste into `Add a skill`: `github.com/owner/repo`, a full GitHub URL with
 * `/tree/<ref>/<path>`, `skills.sh/owner/repo`, or plain `owner/repo`. Returns null when it is not
 * a Skill address.
 */
export function parseSkillLink(input: string): SkillReviewInput | null {
  const alias = input.trim().toLowerCase();
  if (alias === "ponytail") return { source: "github", repo: "dietrichgebert/ponytail", path: "skills/ponytail" };
  if (alias === "grill-me")
    return { source: "github", repo: "mattpocock/skills", path: "skills/productivity/grill-me" };
  const raw = input
    .replace(/[?#].*$/, "")
    .trim()
    .replace(/^https?:\/\//, "")
    .replace(/\/+$/, "");
  if (!raw) return null;
  let source: SkillReviewInput["source"] = "github";
  let rest = raw;
  if (rest.startsWith("github.com/")) rest = rest.slice("github.com/".length);
  else if (rest.startsWith("skills.sh/")) {
    source = "skills.sh";
    rest = rest.slice("skills.sh/".length);
  } else if (rest.includes(".") && rest.split("/")[0]?.includes(".")) return null;
  const parts = rest.split("/");
  if (parts.some((part) => !part || part === "." || part === "..")) return null;
  const [owner, repo, kind, ref, ...path] = parts;
  const seg = /^[A-Za-z0-9_.-]+$/;
  if (!owner || !repo || !seg.test(owner) || !seg.test(repo.replace(/\.git$/, ""))) return null;
  const out: SkillReviewInput = { source, repo: `${owner}/${repo.replace(/\.git$/, "")}`, path: "" };
  if (kind === "tree" || kind === "blob") {
    if (ref) out.ref = ref;
    out.path = path.join("/").replace(/(^|\/)SKILL\.md$/i, "");
  } else if (kind) {
    out.path = [kind, ref, ...path].filter(Boolean).join("/");
  }
  // Decode spaces only. Encoded separators and double escapes must fail validation.
  out.path = out.path.replaceAll("%20", " ");
  const parsed = SkillReviewInput.safeParse(out);
  return parsed.success ? parsed.data : null;
}

export function looksLikeLink(input: string): boolean {
  return (
    /^(ponytail|grill-me)$/i.test(input.trim()) ||
    /github\.com\/|skills\.sh\/|^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+/.test(input.trim())
  );
}
