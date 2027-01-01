import inbox from "../../../../catalog/inbox-helper.json";
import reviewer from "../../../../catalog/code-reviewer.json";
import researcher from "../../../../catalog/researcher.json";
import { ReadyDraft, ReadyPublication } from "@duckbot/data";
import { FAKE_SKILL_SHA } from "@duckbot/harness/testing";
import { changeD1 } from "../servers";

export function seedReadyBots(state: string) {
  const start = [inbox, reviewer, researcher].map((draft) => ReadyDraft.parse(draft));
  const other = [
    ["Email and calendar", "Meeting Prep", "Sums up people and past emails", "research-bot"],
    ["Email and calendar", "Trip Planner", "Plans trips around your calendar", "chief-of-staff"],
    ["Code", "Bug Finder", "Repeats bugs and writes the steps", "code-bot"],
    ["Code", "Release Notes", "Turns merged work into notes", "code-bot"],
    ["Home and money", "Invoice Helper", "Finds invoices and lists due dates", "research-bot"],
    ["Home and money", "Meal Planner", "Plans meals and a shopping list", "chief-of-staff"],
  ] as const;
  const entries = [
    ...start,
    ...other.map(([topic, name, description, character], i): ReadyDraft => ({
      topic,
      name,
      description,
      character,
      place: i + 4,
      apps: [],
      skills: [],
      routines: [],
      instructions: "Use synthetic data only.",
      limits: [],
      examples: [{ question: "What can you do?", expected: "Echo", fixture: "" }],
    })),
  ];
  return entries.map((draft) => {
    const id = crypto.randomUUID();
    const publication = ReadyPublication.parse({
      ...draft,
      changes: "First version",
      questions: draft.examples.map((e) => e.question),
      snapshot: {
        ...draft,
        apps: draft.apps.map((a) => a.toolkit),
        skills: draft.skills.map((slug) => ({
          source: "github",
          name: slug,
          slug,
          repo: "adamabd/duckbot",
          path: "catalog/skills/" + slug,
          commitSha: FAKE_SKILL_SHA,
        })),
      },
    });
    changeD1(
      state,
      "INSERT INTO ready_bots(revision,id,version,draft,test,publication) VALUES(?,?,1,?,?,?)",
      crypto.randomUUID(),
      id,
      '{"fixture":"hidden sample","expected":"private phrase"}',
      '{"results":["private answer"]}',
      JSON.stringify(publication),
    );
    return id;
  });
}

export function seedReadyUpdate(state: string, id: string, version: number) {
  changeD1(
    state,
    `INSERT INTO ready_bots(revision,id,version,draft,publication)
    SELECT ?,id,?,draft,json_set(publication,'$.changes',?,'$.snapshot.instructions',?,'$.snapshot.apps[#]','github')
    FROM ready_bots WHERE id=? AND version=1`,
    crypto.randomUUID(),
    String(version),
    version === 3 ? "Checks the invoice date first." : "Checks invoices.",
    "Read the invoice date before you draft a reply.",
    id,
  );
}
