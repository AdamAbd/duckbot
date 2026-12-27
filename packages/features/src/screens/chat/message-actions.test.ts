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
