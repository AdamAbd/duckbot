import { ReadyDraft } from "@duckbot/data";
import type { AdminSkill } from "@duckbot/domain";

type Skill = Pick<AdminSkill, "id" | "repo" | "path" | "slug" | "status" | "checks">;

// A file names folders. Only the owner's Catalog supplies version IDs.
export function loadBot(input: unknown, catalog: Skill[]): ReadyDraft {
  const draft = ReadyDraft.parse(input);
  const skills = draft.skills.map((slug) => {
    const skill = catalog.find(
      (s) =>
        s.repo === "adamabd/duckbot" && s.path === "catalog/skills/" + slug && s.slug === slug && s.status === "live",
    );
    if (!skill?.checks.length || skill.checks.some((c) => c.result !== "pass"))
      throw new Error("Check and publish the Skill first.");
    return skill.id;
  });
  return { ...draft, skills };
}
