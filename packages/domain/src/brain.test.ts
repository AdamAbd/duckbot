import { expect, it } from "vite-plus/test";
import { z } from "zod";
import { SessionStartPayload } from "./bridge";
import {
  BrainOverrides,
  codingAgentEffort,
  Effort,
  effortOf,
  interactiveBrain,
  ModelSlots,
  resolveAdvancedModel,
  resolveBrain,
  shownSlots,
  slotEffort,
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

it("reads back each Effort level that it saves", () => {
  for (const effort of Effort.options) {
    const slots = ModelSlots.parse({
      main: { ...main, ...slotEffort(effort) },
      background: null,
      backup: null,
      claude: { model: "opus", ...codingAgentEffort(effort) },
      codex: codingAgentEffort(effort),
    });
    for (const saved of [slots.main!, slots.claude!, slots.codex!]) expect(effortOf(saved)).toBe(effort);
  }
  expect(effortOf(codingAgentEffort(undefined))).toBeUndefined();
  // An app that does not know `exactEffort` can change only `effort`.
  expect(effortOf({ effort: "low", exactEffort: "extra" })).toBe("low");
});

it("saves `Extra` and Fast so that an app from before them reads the slots", () => {
  const next: ModelSlots = {
    main: { model: main.model, ...slotEffort("extra"), speed: "fast" },
    background: null,
    backup: null,
    claude: { model: "opus", ...codingAgentEffort("max") },
    codex: { model: "gpt-6-sol", ...codingAgentEffort("extra"), speed: "fast" },
  };
  const three = z.enum(["low", "medium", "high"]).optional();
  const released = z.object({
    main: z.object({ model: z.unknown(), effort: z.enum(["low", "medium", "high", "max"]) }),
    claude: z.object({ model: z.string(), effort: three }),
    codex: z.object({ model: z.string(), effort: three }),
  });
  expect(released.parse(JSON.parse(JSON.stringify(next)))).toEqual({
    main: { model: main.model, effort: "high" },
    claude: { model: "opus", effort: "high" },
    codex: { model: "gpt-6-sol", effort: "high" },
  });
});

it("runs background work at Standard speed, unless the Background Model has Fast", () => {
  const fast = { ...main, speed: "fast" } as const;
  expect(resolveBrain({ ...slots, main: fast })).toEqual({ main: fast, background: main, backup: null });
  expect(resolveBrain({ ...slots, main: fast }, { main: fast }).background).toEqual(main);
  expect(resolveBrain({ ...slots, background: fast }).background).toEqual(fast);
});
it("ignores an Effort or a speed of a newer version", () => {
  const saved = { effort: "high", exactEffort: "ultra", speed: "ultrafast" };
  const slots = ModelSlots.parse({ main: { ...main, ...saved }, background: null, backup: null, codex: saved });
  expect(slots.main).toEqual({ ...main, effort: "high" });
  expect(slots.codex).toEqual({ effort: "high" });
});

it("sends the options of a Coding Agent in fields that an older Desktop app ignores", () => {
  const start = {
    runId: "run_1",
    agent: "codex",
    projectDir: "/tmp",
    prompt: "Fix it",
    mode: "interactive",
    auth: "local_login",
    budget: { maxSeconds: 60 },
    branch: "duckbot/run_1",
    effort: "high",
  };
  expect(SessionStartPayload.parse({ ...start, exactEffort: "xhigh", speed: "fast" })).toMatchObject({
    effort: "high",
    exactEffort: "xhigh",
    speed: "fast",
  });
  expect(SessionStartPayload.safeParse({ ...start, effort: "xhigh" }).success).toBe(false);
});
