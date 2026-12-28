import { expect, it } from "vite-plus/test";
import {
  BrainOverrides,
  interactiveBrain,
  ModelSlots,
  resolveAdvancedModel,
  resolveBrain,
  shownSlots,
  standInModel,
  usedModels,
  withAdvancedChanges,
} from "./brain";
import { ComputerAction } from "./coding";
const main = { model: { vendor: "openai", model: "demo" }, effort: "medium" } as const;
const slots = ModelSlots.parse({
  main,
  background: null,
  backup: null,
  agent: "claude-code",
  claude: { model: "opus", effort: "high" },
});
it("inherits the interactive default until a Bot selects its own Main model", () => {
  expect(interactiveBrain(slots, {}).claude).toEqual(slots.claude);
  expect(interactiveBrain(slots, { main }).agent).toBeUndefined();
  expect(interactiveBrain(slots, { agent: "codex" })).toEqual({ agent: "codex", claude: undefined });
  expect(resolveBrain(slots).background).toEqual(main);
  expect(ModelSlots.safeParse({ ...slots, background: { agent: "codex" } }).success).toBe(false);
});
it.each(["/Users", "../bad", "app/../bad", "runs/temp", "x;ls", "a//b"])(
  "refuses unsafe Sandbox folder %s",
  (folder) => {
    expect(ComputerAction.safeParse({ action: "folder", folder, account: "SECOND" }).success).toBe(false);
  },
);

it("reads the stand-in Model from the newest step that records one", () => {
  const backup = {
    slot: "backup",
    vendor: "google",
    model: "gemini-3-pro",
    instead: "anthropic/claude-opus-5-5",
  } as const;
  const failover = { kind: "failover", output: JSON.stringify(backup) } as const;
  expect(standInModel([{ kind: "tool", output: JSON.stringify(backup) }, failover])).toEqual(backup);
  // Steps from before this record, and other notices.
  expect(standInModel([{ kind: "failover", output: null }])).toBeNull();
  expect(standInModel([failover, { kind: "notice", output: "Still working" }])).toEqual(backup);
});

it("keeps old saved settings valid, and drops an Advanced Model slot that it does not know", () => {
  const old = { main, background: null, backup: null };
  expect(ModelSlots.parse(old)).toEqual(old);
  const decision = { model: { vendor: "openrouter", model: "typesafe/jev-1.16" } } as const;
  const parsed = ModelSlots.parse({ ...old, advanced: { decision, video: decision } });
  expect(parsed).toEqual({ ...old, advanced: { decision } });
  expect(usedModels(parsed)).toEqual([main.model, decision.model]);
  expect(usedModels({ ...parsed, advanced: { decision: null } })).toEqual([main.model]);
});

it("shows the slot of an unproven Model only when the User saved a Model in it", () => {
  const decision = { model: { vendor: "openrouter", model: "typesafe/jev-1.16" } } as const;
  const proven = ["image", "speech", "transcription"];
  expect(shownSlots(undefined, {})).toEqual(proven);
  expect(shownSlots({ decision: null })).toEqual(proven);
  expect(shownSlots({ decision: null }, { decision })).toEqual(["decision", ...proven]);
});

it("gives a Bot its own Advanced Model, no Model, or the global one", () => {
  const jev = (version: string) => ({ model: { vendor: "openrouter", model: `typesafe/jev-${version}` } }) as const;
  const global = (version: string) => ({ ...slots, advanced: { decision: jev(version) } });
  const used = (version: string, brain: BrainOverrides) =>
    resolveAdvancedModel(global(version), brain, "decision")?.model.model ?? null;
  for (const version of ["1.13", "1.16"]) {
    expect(used(version, {})).toBe(`typesafe/jev-${version}`);
    expect(used(version, { advanced: { decision: jev("1.10") } })).toBe("typesafe/jev-1.10");
    expect(used(version, { advanced: { decision: null } })).toBeNull();
  }
  expect(resolveAdvancedModel(slots, {}, "decision")).toBeNull();
  // Old saved settings of a Bot.
  expect(BrainOverrides.parse({ main })).toEqual({ main });
});

it("changes only the Advanced Models that a request has, and `default` removes the own choice", () => {
  const decision = { model: { vendor: "openrouter", model: "typesafe/jev-1.16" } } as const;
  expect(withAdvancedChanges({ decision }, undefined)).toEqual({ decision });
  expect(withAdvancedChanges({ decision }, {})).toEqual({ decision });
  expect(withAdvancedChanges({ decision }, { decision: null })).toEqual({ decision: null });
  expect(withAdvancedChanges({ decision }, { decision: "default" })).toEqual({});
  expect(withAdvancedChanges(undefined, { decision })).toEqual({ decision });
});
