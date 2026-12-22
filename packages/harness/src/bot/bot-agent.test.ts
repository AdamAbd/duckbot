import { Bot } from "@duckbot/domain";
import { describe, expect, it } from "vite-plus/test";
import { defaultBotSettings, formatReplyPreview } from "./bot-helpers";
import { redactLikelySecrets } from "../memory/memory-store";
import { redactSecrets } from "../observability/log";

describe("defaultBotSettings", () => {
  it("enables Heartbeat only for Chief of Staff", () => {
    expect(defaultBotSettings("chief-of-staff").heartbeat.enabled).toBe(true);
    expect(defaultBotSettings("specialist").heartbeat.enabled).toBe(false);
    expect(defaultBotSettings(undefined).heartbeat.enabled).toBe(false);
  });
});

describe("formatReplyPreview", () => {
  it("skips empty and NOTHING_TO_REPORT replies", () => {
    expect(formatReplyPreview("")).toBeNull();
    expect(formatReplyPreview("   ")).toBeNull();
    expect(formatReplyPreview("NOTHING_TO_REPORT")).toBeNull();
    expect(formatReplyPreview("nothing_to_report — all clear")).toBeNull();
  });

  it("strips markdown, removes openui GenUI fences, redacts secrets, and truncates to 120 chars", () => {
    const raw = [
      "### **Morning update**",
      "- Sent [the report](https://example.com) with key sk-proj-1234567890abcdefghijklmnop",
      "```openui",
      'root = Question("Proceed?", ["Yes", "No"])',
      "```",
    ].join("\n");
    const preview = formatReplyPreview(raw, (t) => redactLikelySecrets(redactSecrets(t, ["my-vault-secret"])));
    expect(preview).toBe("Morning update Sent the report with key [redacted]");

    const vaultText = "Token is my-vault-secret for deployment";
    expect(formatReplyPreview(vaultText, (t) => redactSecrets(t, ["my-vault-secret"]))).toBe(
      "Token is [secret] for deployment",
    );

    const long = "word ".repeat(40).trim();
    const truncated = formatReplyPreview(long)!;
    expect(truncated.length).toBeLessThanOrEqual(120);
    expect(truncated.endsWith("…")).toBe(true);
  });

  it("Bot schema accepts optional nullable lastReplyPreview", () => {
    const base = {
      id: "bot_1",
      slug: "chief-of-staff",
      name: "Chief of Staff",
      role: "chief-of-staff" as const,
      createdAt: "2026-12-10T08:00:00.000Z",
    };
    expect(Bot.parse(base).lastReplyPreview).toBeUndefined();
    expect(Bot.parse({ ...base, lastReplyPreview: null }).lastReplyPreview).toBeNull();
    expect(Bot.parse({ ...base, lastReplyPreview: "Checked your inbox." }).lastReplyPreview).toBe(
      "Checked your inbox.",
    );
  });
});
