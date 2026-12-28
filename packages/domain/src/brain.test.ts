import { expect, it } from "vite-plus/test";
import { interactiveBrain, ModelSlots, resolveBrain, standInModel, supportsEffort } from "./brain";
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

it("knows the Models that have Effort", () => {
  expect(supportsEffort({ vendor: "openai", model: "gpt-5.5" })).toBe(true);
  expect(supportsEffort({ vendor: "openai", model: "gpt-4.1" })).toBe(false);
});
