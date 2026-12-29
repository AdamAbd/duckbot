// @vitest-environment jsdom
import { expect, it, vi } from "vite-plus/test";
import { createTauriPlatform } from "./tauri";

const invoke = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

it("gives Rust the Desk item of each alert, with buttons only for an Approval that permits them", async () => {
  const { notify } = createTauriPlatform();
  await notify({ title: "Alex", body: "Needs a key to continue.", deskItemId: "desk_1" });
  expect(invoke).toHaveBeenLastCalledWith("notify", {
    title: "Alex",
    body: "Needs a key to continue.",
    deskItemId: "desk_1",
  });
  const approval = { deskItemId: "desk_2", bot: "alex" };
  await notify({ title: "Alex", body: "Needs your approval.", deskItemId: "desk_2", approval });
  expect(invoke).toHaveBeenLastCalledWith("notify_approval", {
    title: "Alex",
    body: "Needs your approval.",
    ...approval,
  });
});
