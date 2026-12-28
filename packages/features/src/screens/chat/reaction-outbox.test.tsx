// @vitest-environment jsdom
import { ApiError } from "@duckbot/data";
import type { MessageReactions } from "@duckbot/domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { UserText } from "../../app/user-text";
import { fakeStorage } from "../settings/test-utils";
import { ReactionOutbox } from "./reaction-outbox";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

function setup() {
  const userText = new UserText(fakeStorage(), "user_1");
  const outbox = new ReactionOutbox(userText);
  const answers: Array<{ resolve: () => void; reject: (error: unknown) => void }> = [];
  const send = vi.fn(
    (messageId: string, _emoji: string | null) =>
      new Promise<MessageReactions>((resolve, reject) => {
        answers.push({ resolve: () => resolve({ messageId, reactions: [] }), reject });
      }),
  );
  const onSaved = vi.fn();
  const onFailed = vi.fn();
  outbox.connect({ send, onSaved, onFailed });
  const settle = () => vi.advanceTimersByTimeAsync(0);
  return { userText, outbox, answers, send, onSaved, onFailed, settle };
}
const offline = () => new TypeError("Failed to fetch");

describe("ReactionOutbox", () => {
  it("sends at once, and forgets the choice after the server saved it", async () => {
    const t = setup();
    t.outbox.choose("m1", "👍");
    expect(t.outbox.getChoices()).toEqual([{ messageId: "m1", emoji: "👍", status: "sending" }]);
    t.answers[0]!.resolve();
    await t.settle();
    expect(t.onSaved).toHaveBeenCalledTimes(1);
    expect(t.outbox.getChoices()).toEqual([]);
  });

  it("waits without a connection, and goes out one time when it is back", async () => {
    const t = setup();
    t.outbox.choose("m1", "👍");
    t.answers[0]!.reject(offline());
    await t.settle();
    expect(t.outbox.getChoices()).toEqual([{ messageId: "m1", emoji: "👍", status: "waiting" }]);
    expect(t.onFailed).not.toHaveBeenCalled();
    t.outbox.flush();
    t.outbox.flush();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(t.send).toHaveBeenCalledTimes(2);
    t.answers[1]!.resolve();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(t.send).toHaveBeenCalledTimes(2);
    expect(t.outbox.getChoices()).toEqual([]);
  });

  it("sends only the newest choice after the request that is on its way", async () => {
    const t = setup();
    t.outbox.choose("m1", "👍");
    t.outbox.choose("m1", "🎉");
    t.outbox.choose("m1", null);
    expect(t.send).toHaveBeenCalledTimes(1);
    t.answers[0]!.resolve();
    await t.settle();
    expect(t.send.mock.calls).toEqual([
      ["m1", "👍"],
      ["m1", null],
    ]);
    expect(t.onSaved).not.toHaveBeenCalled();
  });

  it("keeps a choice from the moment between the save and the new list", async () => {
    const t = setup();
    t.onSaved.mockImplementationOnce(() => queueMicrotask(() => t.outbox.choose("m1", "🎉")));
    t.outbox.choose("m1", "👍");
    t.answers[0]!.resolve();
    await vi.advanceTimersByTimeAsync(10);
    expect(t.outbox.getChoices()).toEqual([{ messageId: "m1", emoji: "🎉", status: "sending" }]);
    expect(t.send).toHaveBeenLastCalledWith("m1", "🎉");
  });

  it("drops a choice that the server refuses, and is silent when the message is gone", async () => {
    const t = setup();
    t.outbox.choose("m1", "👍");
    t.answers[0]!.reject(new ApiError(500, "internal", "No"));
    await t.settle();
    expect(t.outbox.getChoices()).toEqual([]);
    expect(t.onFailed).toHaveBeenCalledExactlyOnceWith("m1", "👍");
    t.outbox.choose("m2", "👍");
    t.answers[1]!.reject(new ApiError(404, "not_found", "Gone"));
    await t.settle();
    expect(t.outbox.getChoices()).toEqual([]);
    expect(t.onFailed).toHaveBeenCalledTimes(1);
  });

  it("forgets everything at sign-out", async () => {
    const t = setup();
    t.outbox.choose("m1", "👍");
    t.answers[0]!.reject(offline());
    await t.settle();
    t.userText.close();
    expect(t.outbox.getChoices()).toEqual([]);
    await vi.advanceTimersByTimeAsync(20_000);
    t.outbox.choose("m1", "👍");
    expect(t.send).toHaveBeenCalledTimes(1);
  });
});
