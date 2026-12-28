// @vitest-environment jsdom
import {
  ApiClientProvider,
  PickPermissionError,
  PlatformProvider,
  createBrowserPlatform,
  type PickedChatFile,
} from "@duckbot/data";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, it, expect, vi } from "vite-plus/test";
import { splitChatFiles } from "@duckbot/domain";
import { toast } from "@duckbot/ui";
import { FeaturesRoot } from "../../app/config";
import { deleteUserText } from "../../app/user-text";
import { Providers, Signed, USER, fakeClient, fakeStorage } from "../settings/test-utils";
import { NotificationsSection } from "../settings/pages/account";
import { routineClosePatch } from "../routines/routines-screen";
import { isNothingToReportMessage } from "./thread-model";
import { useChatFiles } from "./use-chat-files";
import { useComposerDraft } from "./use-composer-draft";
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
const OPTIONS = { draftKey: "bot.bot", onSend: () => {} };
it("retains the draft on failure and sends the uploaded reference only once after Retry", async () => {
  const call = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(file);
  const onSend = vi.fn();
  const { result } = renderHook(() => useChatFiles("bot", { ...OPTIONS, onSend }), {
    wrapper: wrapperFor({ uploadChatFile: call }),
  });
  await act(async () => result.current.attach([source]));
  expect(result.current.files[0]?.state).toBe("error");
  act(() => result.current.send({ text: "draft" }));
  expect(onSend).not.toHaveBeenCalled();
  await act(async () => result.current.retry(result.current.files[0]!.id));
  expect(call).toHaveBeenLastCalledWith("bot", expect.objectContaining({ data: "b2s=" }), expect.anything());
  // The same id: the server stores one file.
  expect(call.mock.calls[1]![1].id).toBe(call.mock.calls[0]![1].id);
  act(() => result.current.send({ text: "" }));
  expect(onSend).toHaveBeenCalledOnce();
  expect(splitChatFiles((onSend.mock.calls[0]![0] as { text: string }).text)).toEqual({ text: "", files: [file] });
  expect(result.current.files).toHaveLength(0);
});
it("deletes a late upload after removal", async () => {
  let resolve!: (value: typeof file) => void;
  const promise = new Promise<typeof file>((r) => {
    resolve = r;
  });
  const removeChatFile = vi.fn().mockResolvedValue({ ok: true });
  const { result } = renderHook(() => useChatFiles("bot", OPTIONS), {
    wrapper: wrapperFor({ uploadChatFile: () => promise, removeChatFile }),
  });
  await act(async () => result.current.attach([source]));
  const { id } = result.current.files[0]!;
  act(() => result.current.remove(id));
  expect(removeChatFile).not.toHaveBeenCalled();
  await act(async () => resolve(file));
  expect(result.current.files).toHaveLength(0);
  expect(removeChatFile).toHaveBeenCalledExactlyOnceWith("bot", id);
});
it("keeps the first four files and tells how many it did not add", async () => {
  const error = vi.spyOn(toast, "error");
  const { result } = renderHook(() => useChatFiles("bot", OPTIONS), {
    wrapper: wrapperFor({ uploadChatFile: () => new Promise(() => {}) }),
  });
  const files = [1, 2, 3, 4, 5, 6].map(
    (n) => ({ name: `${n}.txt`, size: 2, type: "text/plain", arrayBuffer: () => source.arrayBuffer() }) as File,
  );
  await act(async () => result.current.attach(files));
  expect(result.current.files.map((f) => f.name)).toEqual(["1.txt", "2.txt", "3.txt", "4.txt"]);
  expect(error).toHaveBeenCalledExactlyOnceWith("2 files weren't added", {
    description: "A message takes up to 4 files.",
  });
  error.mockRestore();
});
it("keeps the draft files and tells the User when the camera is off", async () => {
  const error = vi.spyOn(toast, "error");
  const platform = {
    ...createBrowserPlatform(),
    kind: "mobile" as const,
    pickChatFiles: () => Promise.reject(new PickPermissionError("camera")),
  };
  const Outer = wrapperFor({ uploadChatFile: async () => file });
  const { result } = renderHook(() => useChatFiles("bot", OPTIONS), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <Outer>
        <PlatformProvider platform={platform}>{children}</PlatformProvider>
      </Outer>
    ),
  });
  await act(async () => result.current.attach([source]));
  await act(async () => result.current.pick?.("camera"));
  expect(error).toHaveBeenCalledExactlyOnceWith("Camera access is off", expect.anything());
  expect(result.current.files).toHaveLength(1);
  error.mockRestore();
});
it("waits without a connection, starts one time when it returns, and stops at sign-out", async () => {
  const uploadChatFile = vi.fn(
    (_bot: string, _body: unknown, _options: { signal: AbortSignal }) => new Promise(() => {}),
  );
  const client = fakeClient({ me: async () => ({ user: USER, bots: [] }), uploadChatFile });
  const storage = fakeStorage(new Map());
  const { result, rerender } = renderHook(({ connected }) => useChatFiles("bot", { ...OPTIONS, connected }), {
    initialProps: { connected: false },
    wrapper: ({ children }: { children: ReactNode }) => (
      <Providers client={client}>
        <FeaturesRoot config={{ storage }}>
          <Signed>{children}</Signed>
        </FeaturesRoot>
      </Providers>
    ),
  });
  await waitFor(() => expect(result.current).not.toBeNull());
  await act(async () => result.current.attach([source]));
  expect(result.current.files[0]?.state).toBe("waiting");
  expect(uploadChatFile).not.toHaveBeenCalled();
  await act(async () => rerender({ connected: true }));
  await act(async () => rerender({ connected: true }));
  expect(uploadChatFile).toHaveBeenCalledOnce();
  await act(async () => deleteUserText(storage, USER.id));
  expect(uploadChatFile.mock.calls[0]![2].signal.aborted).toBe(true);
  expect(result.current.files).toHaveLength(0);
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
  const onSend = vi.fn();
  const { result } = renderHook(() => useChatFiles("bot", { ...OPTIONS, onSend }), {
    wrapper: wrapperFor({ uploadChatFile: call }),
  });
  const error = vi.spyOn(toast, "error");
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
  expect(call).toHaveBeenCalledWith("bot", expect.objectContaining({ mime: "text/plain" }), expect.anything());
  expect(error).toHaveBeenCalledExactlyOnceWith("2 files weren't added", {
    description: "empty.txt is empty. large.txt is over 5 MB.",
  });
  error.mockRestore();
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

it("creates blob preview URLs for draft images and revokes them on remove, send, and unmount", async () => {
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
    const { result, unmount } = renderHook(() => useChatFiles("bot", OPTIONS), {
      wrapper: wrapperFor({ uploadChatFile: call, removeChatFile: async () => ({ ok: true }) }),
    });

    // Remove revokes preview URL
    await act(async () => result.current.attach([imgSource]));
    expect(result.current.files[0]).toMatchObject({ kind: "image", src: "blob:test-1" });
    act(() => result.current.remove(result.current.files[0]!.id));
    expect(revokeSpy).toHaveBeenCalledWith("blob:test-1");

    // Consume revokes preview URL
    await act(async () => result.current.attach([imgSource]));
    expect(result.current.files[0]).toMatchObject({ kind: "image", src: "blob:test-2" });
    act(() => {
      result.current.send({ text: "caption" });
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

it("uses Mobile previewUri for picked image thumbnails without revoking non-blob URIs", async () => {
  const revokeSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  try {
    const imgFile = { id: "00000000-0000-4000-8000-000000000003", name: "mobile.jpg", size: 4, mime: "image/jpeg" };
    const docFile = { id: "00000000-0000-4000-8000-000000000004", name: "notes.txt", size: 4, mime: "text/plain" };
    const picked: PickedChatFile[] = [
      {
        name: imgFile.name,
        size: imgFile.size,
        type: imgFile.mime,
        previewUri: "file:///var/mobile/photo.jpg",
        readBase64: async () => "AQIDBA==",
      },
      {
        name: docFile.name,
        size: docFile.size,
        type: docFile.mime,
        previewUri: "content://media/notes.txt",
        readBase64: async () => "bm90ZQ==",
      },
    ];
    const call = vi.fn().mockResolvedValueOnce(imgFile).mockResolvedValueOnce(docFile);
    const client = fakeClient({ uploadChatFile: call, removeChatFile: async () => ({ ok: true }) });
    const platform = { ...createBrowserPlatform(), kind: "mobile" as const, pickChatFiles: async () => picked };
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={qc}>
        <ApiClientProvider client={client}>
          <PlatformProvider platform={platform}>{children}</PlatformProvider>
        </ApiClientProvider>
      </QueryClientProvider>
    );

    const { result, unmount } = renderHook(() => useChatFiles("bot", OPTIONS), { wrapper });
    await act(async () => {
      result.current.pick?.("files");
    });
    await waitFor(() => expect(result.current.files).toHaveLength(2));
    expect(result.current.files[0]).toMatchObject({ kind: "image", src: "file:///var/mobile/photo.jpg" });
    expect(result.current.files[1]).toMatchObject({ kind: "file" });
    expect(result.current.files[1]?.src).toBeUndefined();

    act(() => result.current.remove(result.current.files[0]!.id));
    unmount();
    expect(revokeSpy).not.toHaveBeenCalled();
  } finally {
    revokeSpy.mockRestore();
  }
});

it("preserves Composer drafts across edit-mode remounts, flushes synchronously, and flushes on key switch", async () => {
  const store = new Map<string, string>();
  const storage = fakeStorage(store);
  const saved = (name: string) => store.get(`duckbot.draft.user.${USER.id}.${name}`);
  const client = fakeClient({ me: async () => ({ user: USER, bots: [] }) });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <Providers client={client}>
      <FeaturesRoot config={{ storage }}>
        <Signed>{children}</Signed>
      </FeaturesRoot>
    </Providers>
  );

  const { result, rerender, unmount } = renderHook(({ key }: { key: string }) => useComposerDraft(key), {
    initialProps: { key: "bot.chief" },
    wrapper,
  });
  await waitFor(() => expect(result.current).not.toBeNull());

  // Typing updates getCurrent() immediately even before debounce writes to storage.
  act(() => result.current.onChange("work in progress"));
  expect(result.current.getCurrent()).toBe("work in progress");

  // Entering edit mode flushes synchronously so storage is up to date.
  act(() => result.current.flush());
  expect(saved("bot.chief")).toBe("work in progress");
  // Exiting edit mode reads getCurrent() instead of stale initialValue ("").
  expect(result.current.initialValue).toBe("");
  expect(result.current.getCurrent()).toBe("work in progress");

  // Switching threads flushes any pending draft on the previous key and loads the new key.
  act(() => result.current.onChange("updated before switch"));
  store.set(`duckbot.draft.user.${USER.id}.bot.research`, "research draft");
  rerender({ key: "bot.research" });
  expect(saved("bot.chief")).toBe("updated before switch");
  expect(result.current.getCurrent()).toBe("research draft");

  // Unmounting flushes pending draft.
  act(() => result.current.onChange("final research draft"));
  unmount();
  expect(saved("bot.research")).toBe("final research draft");
});

it("filters legacy NOTHING_TO_REPORT strings and parts without hiding empty or normal messages", () => {
  expect(isNothingToReportMessage("NOTHING_TO_REPORT")).toBe(true);
  expect(isNothingToReportMessage("  NOTHING_TO_REPORT \n")).toBe(true);
  expect(isNothingToReportMessage([{ type: "text", content: "NOTHING_TO_REPORT" }])).toBe(true);
  expect(isNothingToReportMessage("")).toBe(false);
  expect(isNothingToReportMessage("   ")).toBe(false);
  expect(isNothingToReportMessage([{ type: "text", content: "" }])).toBe(false);
  expect(isNothingToReportMessage("All clear on your inbox.")).toBe(false);
});
