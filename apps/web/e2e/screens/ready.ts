import { ReadyPublication } from "@duckbot/data";
import { FAKE_SKILL_SHA } from "@duckbot/harness/testing";
import { changeD1 } from "../servers";

export function seedReadyBots(state: string) {
  const entries = [
    ["Start here", "Inbox Helper", "Sorts your email and drafts replies", "chief-of-staff"],
    ["Start here", "Code Reviewer", "Reads pull requests and finds bugs", "code-bot"],
    ["Start here", "Researcher", "Finds sources and checks facts", "research-bot"],
    ["Email and calendar", "Meeting Prep", "Sums up people and past emails", "research-bot"],
    ["Email and calendar", "Trip Planner", "Plans trips around your calendar", "chief-of-staff"],
    ["Code", "Bug Finder", "Repeats bugs and writes the steps", "code-bot"],
    ["Code", "Release Notes", "Turns merged work into notes", "code-bot"],
    ["Home and money", "Invoice Helper", "Finds invoices and lists due dates", "research-bot"],
    ["Home and money", "Meal Planner", "Plans meals and a shopping list", "chief-of-staff"],
  ] as const;
  return entries.map(([topic, name, description, character], i) => {
    const id = crypto.randomUUID();
    const apps = i
      ? []
      : [
          { toolkit: "gmail", need: "Needed" },
          { toolkit: "slack", need: "Optional" },
        ];
    const publication = ReadyPublication.parse({
      topic,
      place: i + 1,
      description,
      apps,
      changes: "First version",
      questions: ["What needs me today?", "Draft a reply to Dana"],
      limits: ["Asks before it sends", "Never deletes email"],
      snapshot: {
        name,
        character,
        instructions: "Use synthetic data only.",
        apps: apps.map((a) => a.toolkit),
        skills: i
          ? []
          : ["summary", "draft", "triage", "follow-up"].map((slug) => ({
              source: "github",
              name: "Sample " + slug,
              slug,
              repo: "acme/skills",
              path: "skills/" + slug,
              commitSha: FAKE_SKILL_SHA,
            })),
        routines: ["Morning summary", "Check drafts"].map((title) => ({
          title,
          schedule: "0 9 * * *",
          prompt: "Summarize",
          timezone: "UTC",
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
