import { expect, it, vi } from "vite-plus/test";

vi.mock("./auth", () => ({}));
vi.mock("./bots", () => ({ NotFoundError: class extends Error {} }));
vi.mock("./recent-sign-in", () => ({}));
vi.mock("@duckbot/harness", () => ({ RPC_ERROR: /x/ }));
const { isNotificationAnswer } = await import("./http");

it("knows an answer from a notification by the address of the service worker (#267)", () => {
  const from = (referer?: string) =>
    isNotificationAnswer(
      new Request("https://duckbot.example/api/bots/b/approvals/a", { headers: referer ? { referer } : {} }),
    );
  expect(from("https://duckbot.example/push-sw.js")).toBe(true);
  expect(from("https://duckbot.example/desk?item=push-sw.js")).toBe(false);
  expect(from("not an address")).toBe(false);
  expect(from()).toBe(false);
});

it("recognizes Android Bot IDs and keeps earlier slug links (#360)", async () => {
  const { approvalUsesBotId } = await import("./http");
  const url = "https://duckbot.example/api/bots/";
  expect(approvalUsesBotId(new Request(url), "bot_123")).toBe(true);
  expect(approvalUsesBotId(new Request(url), "bot-research")).toBe(false);
  expect(approvalUsesBotId(new Request(url + "?by=id"), "123")).toBe(true);
});
