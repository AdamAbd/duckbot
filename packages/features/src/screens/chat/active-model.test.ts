import type { ModelSlots, StandInModel, TurnState, WorkStep } from "@duckbot/domain";
import { describe, expect, it } from "vite-plus/test";
import { activeModel, isWork } from "./active-model";

const slots: ModelSlots = {
  main: { model: { vendor: "anthropic", model: "claude-opus-5-5" }, effort: "medium" },
  background: null,
  backup: { model: { vendor: "google", model: "gemini-3-pro" }, effort: "medium" },
};
const backup: StandInModel = {
  slot: "backup",
  vendor: "google",
  model: "gemini-3-pro",
  instead: "anthropic/claude-opus-5-5",
};
const turn = (minute: number, record?: StandInModel, origin: TurnState["origin"] = "user") => ({
  origin,
  status: "done" as TurnState["status"],
  startedAt: `2026-12-27T10:0${minute}:00.000Z`,
  steps: record ? [{ kind: "failover", output: JSON.stringify(record) } as WorkStep] : [],
});

describe("activeModel", () => {
  it("shows nothing until the settings load, or without a Main Model", () => {
    expect(activeModel(undefined, {}, [])).toEqual({});
    expect(activeModel({ ...slots, main: null }, {}, [])).toEqual({});
  });

  it("shows the Main Model, or the own choice of the Bot", () => {
    expect(activeModel(slots, {}, [turn(1)])).toEqual({ detail: "Opus 5.5", logo: "claude" });
    const main = { model: { vendor: "openai", model: "gpt-5.5" }, effort: "low" } as const;
    expect(activeModel(slots, { main }, [])).toEqual({ detail: "GPT-5.5", logo: "openai" });
    expect(activeModel(slots, { agent: "codex" }, [])).toEqual({ detail: "Codex", logo: "codex" });
    expect(activeModel(slots, { agent: "codex", codex: { model: "gpt-5.5" } }, []).detail).toBe("Codex · GPT-5.5");
    expect(activeModel(slots, { agent: "claude-code", claude: { model: "opus" } }, []).detail).toBe(
      "Claude Code · Opus",
    );
  });

  it("shows the Backup Model while it answers, until the Main Model answers again", () => {
    const shown = { detail: "Gemini 3 Pro · Backup", logo: "gemini" };
    expect(activeModel(slots, {}, [turn(2, backup), turn(1)])).toEqual(shown);
    expect(activeModel(slots, {}, [turn(2, backup), turn(3)]).detail).toBe("Opus 5.5");
    // A Routine that ran later does not say which Model answers in chat.
    expect(activeModel(slots, {}, [turn(2, backup), turn(3, undefined, "routine")])).toEqual(shown);
  });

  it("does not show a Backup Model that also failed", () => {
    expect(activeModel(slots, {}, [{ ...turn(2, backup), status: "failed" }]).detail).toBe("Opus 5.5");
  });

  it("shows the new choice when the User selects another Model after a failure", () => {
    const main = { model: { vendor: "openai", model: "gpt-5.5" }, effort: "low" } as const;
    expect(activeModel(slots, { main }, [turn(2, backup)]).detail).toBe("GPT-5.5");
  });

  it("shows the Model that answers for a Coding Agent that is not available", () => {
    const agent = { agent: "claude-code" } as const;
    expect(activeModel(slots, agent, [turn(1, { ...backup, instead: "claude-code" })]).detail).toBe(
      "Gemini 3 Pro · Backup",
    );
    const main: StandInModel = {
      slot: "main",
      vendor: "anthropic",
      model: "claude-opus-5-5",
      instead: "claude-code",
    };
    expect(activeModel(slots, agent, [turn(1, main)])).toEqual({ detail: "Opus 5.5", logo: "claude" });
    // Without a Background Model, that slot has the Main Model.
    expect(activeModel(slots, agent, [turn(1, { ...main, slot: "background" })]).detail).toBe("Opus 5.5");
  });

  it("a change of the Model is not work, so the avatar still thinks", () => {
    expect((["notice", "failover", "tool"] as const).map((kind) => isWork({ kind }))).toEqual([false, false, true]);
  });
});
