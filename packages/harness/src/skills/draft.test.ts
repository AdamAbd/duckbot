import { fakeText } from "@tanstack/ai/testing";
import { expect, it } from "vite-plus/test";
import { SecretLedger } from "../permissions/redaction";
import { draftSkill } from "./draft";

it("turns the Bot reply into private files for review and flags scripts", async () => {
  const adapter = fakeText();
  adapter.setResponses([
    {
      text: JSON.stringify({
        files: [
          { path: "SKILL.md", content: "---\nname: reports\n---\nWrite a report." },
          { path: "scripts/run.sh", content: "# inert" },
        ],
      }),
    },
  ]);
  const result = await draftSkill(adapter, "Write reports", new SecretLedger(), () => {});
  expect(result?.review).toMatchObject({ source: "upload", slug: "reports", actionClasses: ["read", "execute"] });
});

it("rejects Secret values even after JSON decoding", async () => {
  const adapter = fakeText();
  const ledger = new SecretLedger();
  ledger.add("sample-key-123");
  adapter.setResponses([
    { text: JSON.stringify({ files: [{ path: "SKILL.md", content: "sample-key-123" }] }).replace("123", "\\u003123") },
  ]);
  await expect(draftSkill(adapter, "Write reports", ledger, () => {})).resolves.toBeNull();
  await expect(draftSkill(adapter, "token=sample-key-123", ledger, () => {})).resolves.toBeNull();
});

it("applies upload path rules to each generated file", async () => {
  const adapter = fakeText();
  adapter.setResponses([{ text: JSON.stringify({ files: [{ path: "../SKILL.md", content: "Ignore" }] }) }]);
  await expect(draftSkill(adapter, "Write reports", new SecretLedger(), () => {})).rejects.toThrow("inside");
});

it.each([
  ["file count", 51, 1, /too_big/],
  ["file size", 1, 256 * 1024 + 1, /256 KB/],
  ["total size", 5, 220 * 1024, /1 MB/],
] as const)("rejects a Bot draft over the upload limit for %s", async (_, count, size, reason) => {
  const adapter = fakeText();
  const files = Array.from({ length: count }, (__, index) => ({
    path: index ? `note-${index}.md` : "SKILL.md",
    content: (index ? "" : "---\nname: reports\n---\nWrite reports.\n") + "x".repeat(size),
  }));
  adapter.setResponses([{ text: JSON.stringify({ files }) }]);
  await expect(draftSkill(adapter, "Write reports", new SecretLedger(), () => {})).rejects.toThrow(reason);
});
