import { describe, expect, it } from "vite-plus/test";
import { approvalExpiresAt, canonicalJson, effectiveApprovalStatus } from "./approval";
import { botAgentName, parseBotAgentName } from "./bot";
import { MissingModelKeyError, mapEffort, resolveBrain, EMPTY_MODEL_SLOTS } from "./brain";
import {
  generatePairingCode,
  PairingCode,
  suggestMcpActionClass,
  skillActionClasses,
  BridgeCommand,
} from "./capabilities";
import { traceStatus, workedForLabel } from "./chat";
import { candidateResponders, canBotReplyInGroup, computeReplySummary } from "./collaboration";
import { deskSectionFor, PHASE_1_DESK_TYPES } from "./desk";
import { inverseChange, isProposalBlocked } from "./memory";
import { canStartRun, planCatchUp, runsOnLocalDay } from "./proactivity";
import { claimTask, canTransition, dependenciesMet, LeaseConflictError, releaseExpiredLease } from "./task";
import { checkedLabel, crossesUsageWarning } from "./usage";
import { bindingAllows, MODEL_KEY_BINDINGS, SaveSecretInput, SecretMetadata, secretHint } from "./vault";
import { checkVendorPolicy, DEFAULT_VENDOR_POLICIES } from "./vendor-policy";

describe("Brain and Effort", () => {
  it("requires a Main Model (no free fallback, no Coding Agent Brain)", () => {
    expect(() => resolveBrain(EMPTY_MODEL_SLOTS)).toThrow(MissingModelKeyError);
  });
  it("falls back Background to Main and honours per-Bot overrides", () => {
    const main = { model: { vendor: "openai" as const, model: "gpt-x" }, effort: "medium" as const };
    const bg = { model: { vendor: "openai" as const, model: "gpt-mini" }, effort: "low" as const };
    expect(resolveBrain({ main, background: null, backup: null }).background).toEqual(main);
    expect(resolveBrain({ main, background: null, backup: null }, { background: bg }).background).toEqual(bg);
  });
  it("maps Effort per vendor", () => {
    expect(mapEffort("claude-code", "max")).toBe("max");
    expect(mapEffort("codex", "max")).toBe("xhigh");
    expect(mapEffort("codex", "low")).toBe("low");
    expect(mapEffort("openai", "max")).toBe("high");
  });
});

describe("Approval", () => {
  it("expires after 24 hours and then counts as expired", () => {
    const created = new Date("2026-12-11T00:00:00Z");
    const a = { status: "pending" as const, expiresAt: approvalExpiresAt(created).toISOString() };
    expect(effectiveApprovalStatus(a, new Date("2026-12-11T23:59:00Z"))).toBe("pending");
    expect(effectiveApprovalStatus(a, new Date("2026-12-12T00:00:00Z"))).toBe("expired");
  });
  it("hashes inputs canonically", () => {
    expect(canonicalJson({ b: 1, a: [1, { d: 2, c: 3 }] })).toBe(canonicalJson({ a: [1, { c: 3, d: 2 }], b: 1 }));
  });
});

describe("DO names", () => {
  it("round-trips the BotAgent name", () => {
    expect(parseBotAgentName(botAgentName("u1", "b1"))).toEqual({ userId: "u1", botId: "b1" });
    expect(parseBotAgentName("nocolon")).toBeNull();
  });
});

describe("Runs and Missed Runs", () => {
  it("counts Runs on the local calendar day only", () => {
    const runs = [
      { startedAt: "2026-12-11T16:30:00Z", origin: "routine" as const }, // 23:30 Jakarta (Dec 11)
      { startedAt: "2026-12-11T17:30:00Z", origin: "heartbeat" as const }, // 00:30 Jakarta (Dec 12)
      { startedAt: "2026-12-11T18:00:00Z", origin: "user" as const },
    ];
    expect(runsOnLocalDay(runs, new Date("2026-12-11T20:00:00Z"), "Asia/Jakarta")).toBe(1);
    expect(canStartRun(49, { runsPerDay: 50, codingAgentMinutes: 30 })).toBe(true);
    expect(canStartRun(50, { runsPerDay: 50, codingAgentMinutes: 30 })).toBe(false);
  });
  it("catches up once inside the window and never backfills", () => {
    const now = new Date("2026-12-11T12:00:00Z");
    const missed = [
      { id: "a", scheduledFor: "2026-12-11T07:00:00Z" },
      { id: "b", scheduledFor: "2026-12-11T08:00:00Z" },
    ];
    expect(planCatchUp("run-once", missed, now)).toEqual({ runId: "b", skipIds: ["a"] });
    expect(planCatchUp("skip", missed, now)).toEqual({ runId: null, skipIds: ["b", "a"] });
    expect(planCatchUp("run-once", missed, new Date("2026-12-12T12:00:00Z")).runId).toBeNull();
  });
});

describe("Task and Lease", () => {
  const now = new Date("2026-12-11T00:00:00Z");
  it("follows the status transitions", () => {
    expect(canTransition("todo", "in_progress")).toBe(true);
    expect(canTransition("done", "blocked")).toBe(false);
  });
  it("never lets two Bots hold one Task", () => {
    const claimed = claimTask({ status: "todo", lease: null }, "bot-a", now);
    expect(() => claimTask(claimed, "bot-b", new Date(now.getTime() + 1000))).toThrow(LeaseConflictError);
    // After expiry the Task returns to todo.
    const later = new Date(now.getTime() + 31 * 60_000);
    expect(releaseExpiredLease(claimed, later)).toEqual({ status: "todo", lease: null });
    expect(claimTask(claimed, "bot-b", later).lease.botId).toBe("bot-b");
  });
  it("checks dependencies", () => {
    const status = new Map([
      ["t1", "done" as const],
      ["t2", "todo" as const],
    ]);
    expect(dependenciesMet({ dependsOn: ["t1"] }, status)).toBe(true);
    expect(dependenciesMet({ dependsOn: ["t1", "t2"] }, status)).toBe(false);
  });
});

describe("Desk", () => {
  it("puts items in the documented sections", () => {
    expect(deskSectionFor({ type: "approval", state: "open" })).toBe("needs-you");
    expect(deskSectionFor({ type: "approval", state: "expired" })).toBe("done-while-away");
    expect(deskSectionFor({ type: "dreaming", state: "open" })).toBe("done-while-away");
    expect(deskSectionFor({ type: "usage-warning", state: "open" })).toBe("needs-you");
    expect(PHASE_1_DESK_TYPES).toHaveLength(7);
  });
});

describe("Memory", () => {
  it("blocks a denied Profile Proposal for 30 days", () => {
    const denied = [{ key: "tz", proposedValue: "UTC", status: "denied" as const, resolvedAt: "2026-12-01T00:00:00Z" }];
    expect(isProposalBlocked(denied, { key: "tz", proposedValue: "UTC" }, new Date("2026-12-11T00:00:00Z"))).toBe(true);
    expect(isProposalBlocked(denied, { key: "tz", proposedValue: "UTC" }, new Date("2027-01-01T00:00:00Z"))).toBe(
      false,
    );
  });
  it("computes undo for every changelog op", () => {
    expect(inverseChange({ op: "add", targetId: "m1", before: null, after: "x" }).op).toBe("delete");
    expect(inverseChange({ op: "delete", targetId: "m1", before: "x", after: null })).toEqual({
      op: "add",
      targetId: "m1",
      value: "x",
    });
  });
});

describe("Vault", () => {
  it("never exposes a value field in metadata", () => {
    expect(Object.keys(SecretMetadata.shape)).not.toContain("value");
    expect(secretHint("sk-abcdef1234")).toBe("••••1234");
  });
  it("binds values to host plus header", () => {
    const b = MODEL_KEY_BINDINGS.openai;
    expect(bindingAllows(b, "https://api.openai.com/v1/chat")).toBe(true);
    expect(bindingAllows(b, "https://evil.example.com/v1/chat")).toBe(false);
    expect(bindingAllows(b, "http://localhost:4014/v1", ["localhost:4014"])).toBe(true);
    expect(
      SaveSecretInput.safeParse({ name: "openai key", kind: "model-key", binding: b, value: "x".repeat(10) }).success,
    ).toBe(false);
  });
});

describe("Vendor policy", () => {
  it("applies launch defaults and the kill switch", () => {
    const cc = DEFAULT_VENDOR_POLICIES["claude-code"];
    expect(checkVendorPolicy(cc, "interactive", "local-login")).toEqual({ ok: true });
    expect(checkVendorPolicy(cc, "scheduled", "byok-api-key")).toEqual({ ok: true });
    expect(checkVendorPolicy(cc, "scheduled", "local-login")).toEqual({ ok: false, reason: "auth-mode-discouraged" });
    expect(checkVendorPolicy({ ...cc, blocked: true }, "scheduled", "byok-api-key")).toEqual({
      ok: false,
      reason: "vendor-blocked",
    });
    expect(checkVendorPolicy(DEFAULT_VENDOR_POLICIES.agy, "scheduled", "local-login")).toEqual({ ok: true });
  });
});

describe("Usage", () => {
  it("warns at the threshold and labels capture time", () => {
    expect(crossesUsageWarning({ fiveHourPercent: 81, sevenDayPercent: null })).toBe(true);
    expect(crossesUsageWarning({ fiveHourPercent: 10, sevenDayPercent: 20 })).toBe(false);
    expect(checkedLabel(new Date("2026-12-11T03:12:00Z"), "Asia/Jakarta")).toBe("checked 10:12");
  });
});

describe("Capabilities", () => {
  it("generates valid Pairing codes", () => {
    let seed = 7;
    const rand = (n: number) => Uint8Array.from({ length: n }, () => (seed = (seed * 1103515245 + 12345) % 256));
    const code = generatePairingCode(rand);
    expect(PairingCode.parse(code.toLowerCase())).toBe(code);
    expect(PairingCode.safeParse("ABC").success).toBe(false);
  });
  it("treats MCP annotations as untrusted hints", () => {
    expect(suggestMcpActionClass({})).toBe("destructive");
    expect(suggestMcpActionClass({ readOnlyHint: true })).toBe("read");
  });
  it("forces execute for Skill scripts", () => {
    expect(skillActionClasses([{ isScript: true }], ["read"])).toEqual(["read", "execute"]);
  });
  it("accepts only allowlisted Bridge commands", () => {
    expect(BridgeCommand.safeParse({ type: "shell.exec", cmd: "rm -rf /" }).success).toBe(false);
    expect(BridgeCommand.safeParse({ type: "agents.detect" }).success).toBe(true);
  });
});

describe("Group and Channel", () => {
  it("applies Responder Modes and Round Limit", () => {
    const g = { botIds: ["a", "b", "c"], leadBotId: "a", responderMode: "lead" as const };
    expect(candidateResponders(g, [])).toEqual(["a"]);
    expect(candidateResponders({ ...g, responderMode: "mention" }, ["b"])).toEqual(["b"]);
    expect(candidateResponders({ ...g, responderMode: "all" }, [])).toEqual(["a", "b", "c"]);
    expect(canBotReplyInGroup(5, 6)).toBe(true);
    expect(canBotReplyInGroup(6, 6)).toBe(false);
  });
  it("computes the Reply Summary", () => {
    const s = computeReplySummary([
      { author: { kind: "bot", botId: "b" }, createdAt: "2026-12-11T02:00:00Z" },
      { author: { kind: "bot", botId: "a" }, createdAt: "2026-12-11T01:00:00Z" },
      { author: { kind: "bot", botId: "a" }, createdAt: "2026-12-11T03:00:00Z" },
    ]);
    expect(s).toEqual({ replierIds: ["a", "b"], replyCount: 3, lastReplyAt: "2026-12-11T03:00:00Z" });
  });
});

describe("Chat", () => {
  it("maps tool states to Worked Trace status", () => {
    expect(traceStatus("input-streaming")).toBe("running");
    expect(traceStatus("approval-requested")).toBe("pending");
    expect(traceStatus("complete")).toBeUndefined();
    expect(traceStatus("complete", { outcome: "cancelled" })).toBe("stopped");
    expect(traceStatus("complete", { outcome: "denied" })).toBe("denied");
    expect(workedForLabel(72_000)).toBe("Worked for 1m 12s");
  });
});
