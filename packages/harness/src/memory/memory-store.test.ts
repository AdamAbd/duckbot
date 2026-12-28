import { DAY_MS, fakeClock } from "@duckbot/domain";
import * as schema from "@duckbot/db/bot-agent";
import { describe, expect, it, vi } from "vite-plus/test";
import { testDoDb } from "../testing/do-sqlite";
import { redactSecrets } from "../observability/log";
import { runDreaming } from "./dreaming";
import { MemoryStore } from "./memory-store";
import { SqliteMemoryIndex } from "./vector-index";

function store() {
  const clock = fakeClock("2026-12-10T08:00:00Z");
  const db = testDoDb(schema, schema.migrations);
  return { clock, memory: new MemoryStore({ db, botId: "bot_1", index: new SqliteMemoryIndex(db), clock }) };
}

describe("MemoryStore", () => {
  it("recalls by meaning and undoes changes newest first", async () => {
    const { memory } = store();
    const a = (await memory.addMemory("Prefers short replies in chat", "remember", "asked"))!;
    await memory.addMemory("Works with Dana Lee on the launch", "remember", "asked");
    expect(await memory.addMemory("Prefers short replies in chat", "remember", "asked")).toBeNull();
    const recalled = await memory.recall("how long should replies be", 1);
    expect(recalled[0]!.id).toBe(a.entry.id);

    const upd = (await memory.updateMemory(a.entry.id, "Prefers very short replies", "user", "edit"))!;
    await expect(memory.undo(a.change.id)).rejects.toThrow("[conflict]");
    await memory.undo(upd.id);
    expect(memory.getMemory(a.entry.id)!.content).toBe("Prefers short replies in chat");
    await memory.undo(a.change.id);
    expect(memory.getMemory(a.entry.id)).toBeNull();
  });

  it("a turn ledger adds to the store's Vault redaction and never replaces it (D4)", async () => {
    const clock = fakeClock("2026-12-10T08:00:00Z");
    const db = testDoDb(schema, schema.migrations);
    const vault = ["tok-vault-value-0001"];
    const base = new MemoryStore({
      db,
      botId: "bot_1",
      index: new SqliteMemoryIndex(db),
      clock,
      redact: (t) => redactSecrets(t, vault),
    });
    const turn = base.withRedaction((t) => redactSecrets(t, ["ledger-value-0002"]));
    const added = await turn.addMemory("Token tok-vault-value-0001 and ledger-value-0002", "remember", "asked");
    expect(added!.entry.content).toBe("Token [secret] and [secret]");
  });

  it("profile proposals: approve applies, deny blocks the same proposal for 30 days", async () => {
    const { memory, clock } = store();
    const p = memory.createProposal({ key: "Work hours", value: "08:00–16:00", reason: "Started at 08:00" })!;
    memory.resolveProposal(p.id, "approved");
    expect(memory.profile().find((e) => e.key === "Work hours")!.value).toBe("08:00–16:00");
    const q = memory.createProposal({ key: "City", value: "Berlin", reason: "x" })!;
    memory.resolveProposal(q.id, "denied");
    expect(memory.createProposal({ key: "City", value: "Berlin", reason: "x" })).toBeNull();
    clock.advance(31 * DAY_MS);
    expect(memory.createProposal({ key: "City", value: "Berlin", reason: "x" })).not.toBeNull();
  });

  it("Dreaming does not propose a denied Profile change again for 30 days", async () => {
    const { memory, clock } = store();
    const onProposal = vi.fn(async () => {});
    const dream = async (value: string) => {
      memory.logActivity({ kind: "message", summary: "You sent a message", timezone: "UTC" });
      const plan = async () => ({
        ops: [{ op: "propose-profile" as const, key: "City", value, reason: "x" }],
        summary: "",
      });
      return (await runDreaming({ store: memory, clock, botName: "Bot", runId: "run_1", plan, onProposal })).proposals;
    };
    const [denied] = await dream("Berlin");
    memory.resolveProposal(denied!.id, "denied");
    onProposal.mockClear();

    clock.advance(30 * DAY_MS - 1);
    expect(await dream("Berlin")).toEqual([]);
    expect(onProposal).not.toHaveBeenCalled();
    expect(memory.proposals("pending")).toEqual([]);
    // Another value is another question.
    expect(await dream("Hamburg")).toHaveLength(1);

    clock.advance(1);
    expect(await dream("Berlin")).toHaveLength(1);
  });

  it("activity log is per local day and searchable", () => {
    const { memory } = store();
    memory.logActivity({
      kind: "heartbeat",
      summary: "Heartbeat",
      detail: "Nothing to report",
      timezone: "Asia/Jakarta",
    });
    const view = memory.activity({ day: "2026-12-10" }, "Asia/Jakarta");
    expect(view.entries.map((e) => e.summary)).toEqual(["Heartbeat"]);
    expect(memory.activity({ q: "nothing" }, "Asia/Jakarta").entries).toHaveLength(1);
  });

  it("the day of an event follows the Time zone of the User, also after a change", () => {
    const { memory, clock } = store();
    const log = (summary: string) => memory.logActivity({ kind: "message", summary, timezone: "UTC" });
    clock.set("2026-12-10T16:59:00Z");
    log("before midnight in Jakarta");
    clock.set("2026-12-10T17:00:00Z");
    log("after midnight in Jakarta");
    const titles = (timezone: string, day?: string) =>
      memory.activity(day ? { day } : {}, timezone).entries.map((e) => `${e.day} ${e.summary}`);

    expect(titles("UTC")).toHaveLength(2);
    expect(memory.countActivityToday("UTC")).toBe(2);
    expect(titles("Asia/Jakarta")).toEqual(["2026-12-11 after midnight in Jakarta"]);
    expect(memory.countActivityToday("Asia/Jakarta")).toBe(1);
    expect(titles("Asia/Jakarta", "2026-12-10")).toEqual(["2026-12-10 before midnight in Jakarta"]);
    expect(memory.activity({}, "Asia/Jakarta").days).toEqual(["2026-12-11", "2026-12-10"]);
    expect(memory.activity({ q: "before" }, "Asia/Jakarta").entries[0]!.day).toBe("2026-12-10");
  });
});
