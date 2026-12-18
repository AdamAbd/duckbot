// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, it, expect, vi } from "vite-plus/test";
import { splitChatFiles } from "@duckbot/domain";
import { Providers, fakeClient } from "../settings/test-utils";
import { NotificationsSection } from "../settings/pages/account";
import { routineClosePatch } from "../routines/routines-screen";
import { useChatFiles } from "./use-chat-files";
import { useApprovalActions } from "./approval-block";
import type { ReactNode } from "react";

afterEach(cleanup);
const file = { id: "00000000-0000-4000-8000-000000000001", name: "test.txt", size: 2, mime: "text/plain" };
const source = {
  ...file,
  type: file.mime,
  arrayBuffer: async () => new TextEncoder().encode("ok").buffer,
} as unknown as File;
function wrapperFor(methods: Parameters<typeof fakeClient>[0]) {
  const client = fakeClient(methods);
  return function Wrapper({ children }: { children: ReactNode }) {
    return <Providers client={client}>{children}</Providers>;
  };
}
it("retains the draft on failure and sends the uploaded reference only once after Retry", async () => {
  const call = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(file);
  const { result } = renderHook(() => useChatFiles("bot"), { wrapper: wrapperFor({ call }) });
  await act(async () => result.current.attach([source]));
  expect(result.current.files[0]?.state).toBe("error");
  expect(result.current.consume("draft")).toBeNull();
  await act(async () => result.current.retry("1"));
  expect(call).toHaveBeenLastCalledWith(
    "uploadChatFile",
    expect.objectContaining({ body: expect.objectContaining({ data: "b2s=" }) }),
  );
  act(() => {
    expect(splitChatFiles(result.current.consume("")!)).toEqual({ text: "", files: [file] });
  });
  expect(result.current.files).toHaveLength(0);
});
it("deletes a late upload after removal", async () => {
  let resolve!: (value: typeof file) => void;
  const promise = new Promise<typeof file>((r) => {
    resolve = r;
  });
  const call = vi.fn().mockReturnValueOnce(promise).mockResolvedValue({ ok: true });
  const { result } = renderHook(() => useChatFiles("bot"), { wrapper: wrapperFor({ call }) });
  await act(async () => result.current.attach([source]));
  act(() => result.current.remove("1"));
  await act(async () => resolve(file));
  expect(result.current.files).toHaveLength(0);
  expect(call).toHaveBeenLastCalledWith("removeChatFile", { params: { bot: "bot" }, body: { id: file.id } });
});
it("sends only one decision for a double tap", async () => {
  const resolveApproval = vi.fn().mockResolvedValue({ status: "denied" });
  const { result } = renderHook(() => useApprovalActions("bot"), { wrapper: wrapperFor({ resolveApproval }) });
  await act(async () => {
    result.current.answer("a", false);
    result.current.answer("a", true);
  });
  expect(resolveApproval).toHaveBeenCalledTimes(1);
});
it("clears the previous week and day only when a Routine disappears", () => {
  const selected = { week: "2025-01-06", day: "2025-01-07", bot: "chief", routine: "gone", rbot: "chief" };
  expect({ ...selected, ...routineClosePatch(true) }).toEqual({
    bot: "chief",
    week: undefined,
    day: undefined,
    routine: undefined,
    rbot: undefined,
  });
  expect({ ...selected, ...routineClosePatch(false) }.week).toBe(selected.week);
});
it("keeps event choices available without device permission and locks Desktop Run notices", async () => {
  const prefs = { needsYou: true, doneWhileAway: true, runStartedOnDesktop: true };
  const update = vi.fn().mockResolvedValue({ ...prefs, needsYou: false });
  render(<NotificationsSection focus={false} />, {
    wrapper: wrapperFor({ getNotificationSettings: async () => prefs, updateNotificationSettings: update }),
  });
  const toggle = await screen.findByRole("switch", { name: "Needs you" });
  expect(screen.getByRole("switch", { name: "This browser" }).getAttribute("aria-checked")).toBe("false");
  fireEvent.click(toggle);
  await waitFor(() => expect(update).toHaveBeenCalledWith({ needsYou: false }));
  const locked = screen.getByRole("switch", { name: "Run started on a Desktop" });
  expect(locked.getAttribute("aria-checked")).toBe("true");
  expect(locked.hasAttribute("disabled")).toBe(true);
});
it("accepts a text file without a MIME type and rejects empty or oversized files before reading them", async () => {
  const call = vi.fn().mockResolvedValue(file);
  const { result } = renderHook(() => useChatFiles("bot"), { wrapper: wrapperFor({ call }) });
  const read = vi.fn();
  const empty = { name: "empty.txt", size: 0, type: "", arrayBuffer: read } as unknown as File;
  const large = { name: "large.txt", size: 5 * 1024 * 1024 + 1, type: "", arrayBuffer: read } as unknown as File;
  await act(async () =>
    result.current.attach([
      empty,
      large,
      { name: source.name, size: source.size, type: "", arrayBuffer: () => source.arrayBuffer() } as File,
    ]),
  );
  expect(read).not.toHaveBeenCalled();
  expect(call).toHaveBeenCalledTimes(1);
  expect(call).toHaveBeenCalledWith(
    "uploadChatFile",
    expect.objectContaining({
      body: expect.objectContaining({ mime: "text/plain" }),
    }),
  );
});

it("retries the same account event after a failed save without requesting device access", async () => {
  const prefs = { needsYou: true, doneWhileAway: true, runStartedOnDesktop: true };
  const update = vi
    .fn()
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValue({ ...prefs, needsYou: false });
  render(<NotificationsSection focus={false} />, {
    wrapper: wrapperFor({ getNotificationSettings: async () => prefs, updateNotificationSettings: update }),
  });
  fireEvent.click(await screen.findByRole("switch", { name: "Needs you" }));
  fireEvent.click(await screen.findByRole("button", { name: "Retry saving preferences" }));
  await waitFor(() => expect(update).toHaveBeenCalledTimes(2));
  expect(update.mock.calls[1]).toEqual([{ needsYou: false }]);
  await waitFor(() => expect(screen.queryByRole("button", { name: "Retry saving preferences" })).toBeNull());
});

it("creates blob preview URLs for draft images and revokes them on remove, consume, and unmount", async () => {
  let seq = 0;
  const createSpy = vi.spyOn(URL, "createObjectURL").mockImplementation(() => `blob:test-${++seq}`);
  const revokeSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  try {
    const imgFile = { id: "00000000-0000-4000-8000-000000000002", name: "photo.png", size: 4, mime: "image/png" };
    const imgSource = {
      ...imgFile,
      type: imgFile.mime,
      arrayBuffer: async () => new Uint8Array([1, 2, 3, 4]).buffer,
    } as unknown as File;
    const call = vi.fn().mockResolvedValue(imgFile);
    const { result, unmount } = renderHook(() => useChatFiles("bot"), { wrapper: wrapperFor({ call }) });

    // Remove revokes preview URL
    await act(async () => result.current.attach([imgSource]));
    expect(result.current.files[0]).toMatchObject({ kind: "image", src: "blob:test-1" });
    act(() => result.current.remove("1"));
    expect(revokeSpy).toHaveBeenCalledWith("blob:test-1");

    // Consume revokes preview URL
    await act(async () => result.current.attach([imgSource]));
    expect(result.current.files[0]).toMatchObject({ kind: "image", src: "blob:test-2" });
    act(() => {
      result.current.consume("caption");
    });
    expect(revokeSpy).toHaveBeenCalledWith("blob:test-2");

    // Unmount revokes preview URL
    await act(async () => result.current.attach([imgSource]));
    expect(result.current.files[0]).toMatchObject({ kind: "image", src: "blob:test-3" });
    unmount();
    expect(revokeSpy).toHaveBeenCalledWith("blob:test-3");
  } finally {
    createSpy.mockRestore();
    revokeSpy.mockRestore();
  }
});
