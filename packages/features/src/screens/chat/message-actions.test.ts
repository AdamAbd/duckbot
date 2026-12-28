import { afterEach, expect, it, vi } from "vite-plus/test";

const ui = vi.hoisted(() => ({
  copyMarkdown: vi.fn(async (_text: string) => true),
  copyRichText: vi.fn(async (_part: { text: string }) => true),
  toast: Object.assign(vi.fn(), { error: vi.fn() }),
}));
vi.mock("@duckbot/ui", () => ui);
const { copySelection, messageActions } = await import("./message-actions");

afterEach(() => vi.clearAllMocks());

const labels = (options: Parameters<typeof messageActions>[0], place: "bar" | "more" | "touch") =>
  messageActions(options)
    .filter((a) => (a.places as readonly string[]).includes(place))
    .map((a) => a.label);

it("gives the bar, the More menu and the mobile menu from one list", () => {
  const bot = { text: "Hi", onRetry: () => {} };
  expect(labels(bot, "bar")).toEqual(["Copy"]);
  expect(labels(bot, "more")).toEqual(["Copy this part", "Retry"]);
  expect(labels(bot, "touch")).toEqual(["Copy", "Select text", "Retry"]);
  const user = { text: "Hi", onEdit: () => {} };
  expect(labels(user, "more")).toEqual(["Copy this part", "Edit"]);
  expect(labels(user, "touch")).toEqual(["Copy", "Select text", "Edit"]);
});

it("has one entry that shows or hides the steps, before Retry", () => {
  const onToggle = vi.fn();
  const bot = (shown: boolean) => ({ text: "Hi", onRetry: () => {}, steps: { shown, onToggle } });
  expect(labels(bot(false), "bar")).toEqual(["Copy"]);
  expect(labels(bot(false), "more")).toEqual(["Copy this part", "Show steps", "Retry"]);
  expect(labels(bot(true), "touch")).toEqual(["Copy", "Select text", "Hide steps", "Retry"]);
  messageActions(bot(false))
    .find((a) => a.id === "steps")!
    .onAction?.();
  expect(onToggle).toHaveBeenCalledTimes(1);
});

it("has React first in the bar, also while the reply streams", () => {
  const react = { quick: ["👍"], recent: [], selected: null, onPick: () => {} };
  expect(labels({ react, text: "Hi" }, "bar")).toEqual(["React", "Copy"]);
  expect(labels({ react, text: "Hi" }, "touch")).toEqual(["Copy", "Select text"]);
  expect(messageActions({ react })).toMatchObject([{ id: "react", shortcut: "e", picker: react }]);
});

it("has Reply after React, also while the reply streams, and gives it the selected words", () => {
  const onReply = vi.fn();
  expect(labels({ onReply, text: "Hi" }, "bar")).toEqual(["Reply", "Copy"]);
  expect(labels({ onReply, text: "Hi" }, "touch")).toEqual(["Reply", "Copy", "Select text"]);
  const [reply] = messageActions({ onReply });
  expect(reply).toMatchObject({ id: "reply", shortcut: "r", places: ["bar", "touch", "selection"] });
  reply!.onAction?.();
  reply!.onAction?.({ text: "Friday" });
  expect(onReply.mock.calls).toEqual([[undefined], ["Friday"]]);
});

it("has no Copy without the finished text, and no Retry or Edit for other messages", () => {
  expect(messageActions({})).toEqual([]);
  expect(labels({ text: "Hi" }, "more")).toEqual(["Copy this part"]);
  expect(messageActions({ text: "plan.txt", onlyFiles: true }).map((a) => a.id)).toEqual(["copy"]);
});

it("copies the full Markdown or the given words, and tells the result", async () => {
  const copy = messageActions({ text: "**Hi**" })[0]!;
  copy.onAction?.();
  expect(ui.copyMarkdown).toHaveBeenCalledWith("**Hi**");
  await vi.waitFor(() => expect(ui.toast).toHaveBeenCalledWith("Copied"));
  copySelection.onAction?.({ text: "Hi" });
  expect(ui.copyRichText).toHaveBeenCalledWith({ text: "Hi" });
  ui.copyMarkdown.mockResolvedValueOnce(false);
  copy.onAction?.();
  await vi.waitFor(() => expect(ui.toast.error).toHaveBeenCalledWith("Couldn't copy. Try again."));
});
