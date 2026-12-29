import { describe, expect, it } from "vite-plus/test";
import { ChannelPost, GroupMessage } from "./collaboration";

describe("the problem of a message in a Group or a Channel (#278)", () => {
  const base = { id: "m_1", author: { kind: "system" }, createdAt: "2026-12-29T09:00:00.000Z" };
  const load = (problem?: object) => [
    GroupMessage.parse({ ...base, groupId: "grp_1", text: "Bot couldn't finish.", kind: "notice", problem }),
    ChannelPost.parse({ ...base, channelId: "chn_1", threadId: "cthr_1", markdown: "Bot couldn't finish.", problem }),
  ];

  it("loads a message of an earlier version, and one with a reason that this version does not know", () => {
    for (const problem of [undefined, { botId: "bot_1", reason: { code: "from_a_newer_server" } }])
      expect(load(problem).map((m) => m.problem)).toEqual([undefined, undefined]);
  });

  it("keeps a stopped Model", () => {
    const reason = { code: "model_stopped", vendor: "openai", model: "gpt-5-mini", slot: "main", day: null };
    expect(load({ botId: "bot_1", reason }).map((m) => m.problem?.reason)).toEqual([reason, reason]);
  });
});
