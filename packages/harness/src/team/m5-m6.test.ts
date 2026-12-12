import * as botSchema from "@duckbot/db/bot-agent";
import { fakeClock } from "@duckbot/domain";
import { describe, expect, it, vi } from "vite-plus/test";
import { MemoryStore } from "../memory/memory-store";
import { SqliteMemoryIndex } from "../memory/vector-index";
import { logEvent, scrubFields } from "../observability/log";
import { testDoDb } from "../testing/do-sqlite";
import { echoGroupRouting, echoResponse } from "../turn/echo-model";
import { groupRoutingPrompt } from "@duckbot/domain";
import { hashReportToken, newReportToken, renderReportHtml } from "./report";

function store(botId: string) {
  const db = testDoDb(botSchema, botSchema.migrations);
  return new MemoryStore({
    db,
    botId,
    index: new SqliteMemoryIndex(db),
    clock: fakeClock(new Date("2026-12-11T09:00:00Z")),
    redact: (t) => t,
  });
}

describe("Shared User Memory (M5)", () => {
  it("replaceProfile makes a Bot's Profile equal to the shared Profile without changelog rows", () => {
    const research = store("bot_research");
    research.setProfile("Timezone", "UTC", "Changed by you", "user");
    const before = research.changelog({}).length;
    const changed = research.replaceProfile([
      { key: "Name", value: "Alex" },
      { key: "Role", value: "Founder" },
    ]);
    expect(changed).toBe(true);
    expect(research.profile().map((e) => [e.key, e.value])).toEqual([
      ["Name", "Alex"],
      ["Role", "Founder"],
    ]);
    expect(research.changelog({}).length).toBe(before);
    expect(
      research.replaceProfile([
        { key: "Name", value: "Alex" },
        { key: "Role", value: "Founder" },
      ]),
    ).toBe(false);
  });

  it("Long-term Memory is private until the User marks an entry shared", async () => {
    const cos = store("bot_cos");
    const added = await cos.addMemory("The User prefers short weekly reports.", "user", "Added by you");
    expect(added!.entry.shared).toBe(false);
    const shared = cos.setShared(added!.entry.id, true);
    expect(shared.shared).toBe(true);
    expect(cos.setShared(added!.entry.id, false).shared).toBe(false);
    // A second Bot has its own store: nothing leaks without the UserHub shared copy.
    expect((await store("bot_research").longTerm()).length).toBe(0);
  });
});

describe("Echo Model Group routing (M6 Auto mode)", () => {
  const members = [
    { slug: "chief-of-staff", name: "Chief of Staff", description: "" },
    { slug: "research-bot", name: "Research Bot", description: "finds sources" },
  ];
  it("picks the Bots the message names, else the first Bot", () => {
    expect(JSON.parse(echoGroupRouting(groupRoutingPrompt("research bot, find sources", members)))).toEqual([
      "research-bot",
    ]);
    expect(JSON.parse(echoGroupRouting(groupRoutingPrompt("hello there", members)))).toEqual(["chief-of-staff"]);
  });
  it("answers the routing prompt through echoResponse", () => {
    const answer = echoResponse([{ role: "user", content: groupRoutingPrompt("ask research-bot", members) }], 0);
    expect(answer.text).toBe('["research-bot"]');
  });
});

describe("Reports (M6)", () => {
  it("escapes all text and never emits links, scripts or raw HTML", () => {
    const html = renderReportHtml(
      "Prices <b>",
      "# Plans\n- **Acme** <script>alert(1)</script>\n[x](javascript:alert(1))\n| a | b |",
    );
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<a ");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("<strong>Acme</strong>");
    expect(html).toContain("<title>Prices &lt;b&gt;</title>");
  });
  it("tokens are random; only a SHA-256 hex is stored", async () => {
    const a = newReportToken();
    expect(a).not.toBe(newReportToken());
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(await hashReportToken(a)).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("Log scrubbing for M5/M6 events", () => {
  it("keeps ids and counts, redacts chat text in any field", () => {
    const fields = scrubFields({
      groupId: "grp_1",
      channelId: "chn_1",
      delegationId: "a3f1-22",
      hop: 2,
      trigger: "new-thread",
      refusal: "hop-limit",
      length: 42,
      text: "Compare pricing for our top three competitors.",
      trigger2: "x",
      step: "Writing a summary for Dana",
    });
    expect(fields).toEqual({
      groupId: "grp_1",
      channelId: "chn_1",
      delegationId: "a3f1-22",
      hop: 2,
      trigger: "new-thread",
      refusal: "hop-limit",
      length: 42,
      text: "[redacted]",
      trigger2: "[redacted]",
      step: "[redacted]",
    });
  });
  it("logEvent never prints message or Memory text", () => {
    const spy = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    logEvent("info", "group.reply", { groupId: "grp_1", botId: "bot_1", status: "Secret plan: launch on Friday" });
    logEvent("warn", "delegation.refused", { botId: "bot_1", refusal: "The User prefers short weekly reports." });
    const out = [...spy.mock.calls, ...warn.mock.calls].map((c) => String(c[0])).join("\n");
    expect(out).not.toContain("launch on Friday");
    expect(out).not.toContain("weekly reports");
    expect(out).toContain("group.reply");
    spy.mockRestore();
    warn.mockRestore();
  });
});
