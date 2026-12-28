// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { UserText } from "../../app/user-text";
import { fakeStorage } from "../settings/test-utils";

const current = vi.hoisted(() => ({ text: undefined as unknown }));
vi.mock("../../app/config", () => ({ useUserText: () => current.text }));
const { useGiveFirstPrompt, useSendFirstPrompt } = await import("./first-prompt");

beforeEach(() => {
  current.text = new UserText(fakeStorage(), "u_1");
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function give(bot = "cos") {
  const { result } = renderHook(() => useGiveFirstPrompt());
  act(() => result.current(bot, "Hello"));
}
function chat(bot = "cos", ready = false) {
  const send = vi.fn();
  const view = renderHook((p: { ready: boolean }) => useSendFirstPrompt(bot, p.ready, send), {
    initialProps: { ready },
    wrapper: StrictMode,
  });
  return { send, view };
}

it("sends the prompt one time, when the chat is ready", () => {
  give();
  const { send, view } = chat();
  expect(send).not.toHaveBeenCalled();
  view.rerender({ ready: true });
  expect(send).toHaveBeenCalledExactlyOnceWith("Hello");
  view.rerender({ ready: false });
  view.rerender({ ready: true });
  view.unmount();
  expect(chat("cos", true).send).not.toHaveBeenCalled();
  expect(send).toHaveBeenCalledOnce();
});

it("sends it to a chat that is already open below Settings, and to no other Bot", () => {
  const open = chat("cos", true);
  const other = chat("research", true);
  give();
  expect(open.send).toHaveBeenCalledOnce();
  expect(other.send).not.toHaveBeenCalled();
});

it("does not send an old prompt, or the prompt of a User who signed out", () => {
  vi.useFakeTimers();
  give();
  vi.advanceTimersByTime(61_000);
  expect(chat("cos", true).send).not.toHaveBeenCalled();
  give();
  (current.text as UserText).close();
  expect(chat("cos", true).send).not.toHaveBeenCalled();
});
