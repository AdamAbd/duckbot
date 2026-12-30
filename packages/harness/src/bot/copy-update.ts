import { appName, canonicalJson, type Routine, type SharedSkill } from "@duckbot/domain";

export interface CopySource {
  instructions: string;
  apps: string[];
  skills: SharedSkill[];
  routines: Pick<Routine, "title" | "prompt" | "schedule" | "timezone">[];
}

function additions<T>(before: T[], after: T[]) {
  const remaining = before.map(canonicalJson);
  return after.filter((item) => {
    const index = remaining.indexOf(canonicalJson(item));
    if (index < 0) return true;
    remaining.splice(index, 1);
    return false;
  });
}

/** Compare two fixed versions. Local edits alone never cause an update. */
export function changesForCopy(before: CopySource, after: CopySource, current: string) {
  const instructions = before.instructions === after.instructions ? null : after.instructions;
  const skills = additions(before.skills, after.skills);
  const routines = additions(before.routines, after.routines);
  const apps = additions(before.apps, after.apps);
  const removed = [
    ...before.skills.filter((s) => !after.skills.some((next) => next.slug === s.slug)).map((s) => "Skill: " + s.name),
    ...additions(after.routines, before.routines).map((r) => "Routine: " + r.title),
    ...additions(after.apps, before.apps).map((app) => "App: " + appName(app)),
  ];
  if (instructions === null && !skills.length && !routines.length && !apps.length && !removed.length) return null;
  return {
    instructions,
    edited: instructions !== null && current !== before.instructions,
    skills,
    routines,
    apps,
    removed,
  };
}
