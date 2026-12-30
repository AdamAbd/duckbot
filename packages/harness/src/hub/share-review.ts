import { createHash } from "node:crypto";
import type { Bot, Routine, Skill } from "@duckbot/domain";

export type ShareSource = Pick<Bot, "name" | "character"> & {
  apps?: string[];
  instructions: string;
  skills: (Pick<Skill, "source" | "name" | "slug" | "repo" | "path" | "commitSha"> & {
    manifest: string | null;
    additionalText: string[] | null;
  })[];
  routines: (Pick<Routine, "title" | "prompt" | "schedule" | "timezone" | "catchUp"> & { watched: boolean })[];
};

const patterns = [
  ["Email address", /[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi],
  [
    "Possible key",
    /\b(?:(?:sk|pk|ghp|gho|github_pat|xox[baprs])[-_][\w.-]{6,}|AKIA[A-Z0-9]{16}|(?:api[-_ ]?key|token|password|secret)\s*[:=]\s*\S+|bearer\s+\S+)/gi,
  ],
  ["Local path", /(?:[a-z]:[\\/]|~\/|\/(?:users|home|private|var|tmp|etc|root|mnt|opt|volumes)\/)[^\s"']+/gi],
] as const;

/** Run inside UserHub. Never return a Vault value or the contents of a private Skill. */
export function reviewShare(source: ShareSource, values: string[], remove?: string[]) {
  const hash = createHash("sha256").update(JSON.stringify(source));
  const issues = new Map<string, { kind: string; section: string; required: boolean }>();
  const removals = new Set<string>();
  const vault = values.filter(Boolean).sort((a, b) => b.length - a.length);
  function flag(section: string, kind: string, required = false) {
    const key = section + "/" + kind;
    issues.set(key, { section, kind, required });
    if (required) hash.update(JSON.stringify(key));
    const selected = required || remove === undefined || remove.includes(key);
    if (selected) removals.add(section);
    return selected;
  }
  function check(section: string, original: string) {
    let text = original;
    for (const value of vault) {
      if (!text.includes(value)) continue;
      flag(section, "Vault value", true);
      text = text.replaceAll(value, "[removed]");
    }
    // Bind the check to the mandatory edits before the User makes optional choices.
    hash.update(JSON.stringify([section, text]));
    for (const [kind, pattern] of patterns) {
      text = text.replace(pattern, (match) => (flag(section, kind) ? "[removed]" : match));
    }
    return text;
  }
  const snapshot = {
    ...(source.apps?.length ? { apps: source.apps } : {}),
    name: check("Name", source.name).slice(0, 80),
    character: source.character,
    instructions: check("Instructions", source.instructions).slice(0, 4000),
    skills: source.skills.flatMap(({ source, name, slug, repo, path, commitSha, manifest, additionalText }, index) => {
      if (source !== "github" && source !== "skills.sh") {
        flag("Skills", "Private Skill", true);
        return [];
      }
      // Never change a repository or path. Leave the Skill out if a reference needs an edit.
      const section = "Skill " + (index + 1);
      if (!manifest) {
        flag(section, "Missing SKILL.md", true);
        return [];
      }
      if (!additionalText) {
        flag(section, "Missing Skill file", true);
        return [];
      }
      const skill = { source, name, slug, repo, path, commitSha };
      for (const text of [...Object.values(skill), manifest, ...additionalText]) check(section, text);
      return removals.has(section) ? [] : [skill];
    }),
    routines: source.routines.flatMap(({ title, prompt, schedule, timezone, watched, catchUp }, index) => {
      const section = "Routine " + (index + 1);
      // The copy supports only unconditional schedules with one catch-up Run.
      if (watched || catchUp !== "run-once") {
        flag(
          section,
          watched ? "Cannot share a watched Routine" : "Cannot share a Routine that skips missed Runs",
          true,
        );
        return [];
      }
      const row = {
        title: check(section, title).slice(0, 120),
        prompt: check(section, prompt).slice(0, 4000),
        schedule,
        timezone,
      };
      const checkedSchedule = check(section, schedule);
      const checkedTimezone = check(section, timezone);
      if (checkedSchedule !== schedule || checkedTimezone !== timezone) return [];
      return [row];
    }),
  };
  // Fail closed for overlapping values or a match created by removal itself.
  JSON.stringify(snapshot, (_key, value: unknown) => {
    if (typeof value === "string" && vault.some((secret) => value.includes(secret)))
      throw new Error("Cannot make a safe snapshot.");
    return value;
  });
  const revision = hash.digest("hex");
  return { revision, issues: Array.from(issues.values()), snapshot };
}
