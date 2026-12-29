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
