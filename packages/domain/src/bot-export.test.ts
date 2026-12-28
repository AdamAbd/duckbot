import { expect, it } from "vite-plus/test";
import { botExportFile, type BotExport } from "./bot-export";
import { withChatFiles } from "./chat-files";

const memory: BotExport["memory"] = {
  bot: "Code Bot",
  exportedAt: "2026-12-28T10:00:00.000Z",
  profile: [{ key: "City", value: "Berlin", updatedAt: "2026-12-28T10:00:00.000Z" }],
  longTermMemory: [],
  activityLog: [],
  changelog: [],
};

it("has each message with its tools, its files and the Memory, and no thinking text", () => {
  const files = [{ id: crypto.randomUUID(), name: "plan.txt", mime: "text/plain" as const, size: 4 }];
  const file = botExportFile(
    {
      memory,
      messages: [
        {
          role: "user",
          createdAt: "2026-12-27T09:30:00.000Z",
          parts: [{ type: "text", content: withChatFiles("Did the build pass?", files) }],
        },
        {
          role: "assistant",
          createdAt: "2026-12-27T09:31:00.000Z",
          parts: [
            { type: "thinking", content: "hidden thought" },
            { type: "tool-call", id: "c1", name: "run_checks", arguments: '{"all":true}', state: "complete" },
            {
              type: "tool-result",
              toolCallId: "c1",
              content: "```\n# not a title\n```",
              state: "complete",
              outcome: "ok",
            },
            { type: "text", content: "Yes." },
          ],
        },
      ],
    },
    "code-bot",
  );
  expect(file).toMatchObject({ filename: "code-bot-2026-12-28.md", mimeType: "text/markdown" });
  expect(file.content).toContain("## You, 2026-12-27 09:30 UTC\n\nDid the build pass?\n\nFiles: plan.txt\n");
  expect(file.content).toContain('## Code Bot, 2026-12-27 09:31 UTC\n\nTool: run_checks\n\n```\n{"all":true}\n```');
  // A longer fence, so the result cannot end the block.
  expect(file.content).toContain("````\n```\n# not a title\n```\n````");
  expect(file.content).toContain("Yes.");
  expect(file.content).not.toContain("hidden thought");
  expect(file.content).toContain("- **City:** Berlin");
});

it("says that there are no chats", () => {
  expect(botExportFile({ memory, messages: [] }, "code-bot").content).toContain("Nothing yet.\n\n# Code Bot memory");
});
