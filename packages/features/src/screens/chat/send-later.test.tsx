// @vitest-environment jsdom
import { splitChatFiles, type ChatFile, type Quote } from "@duckbot/domain";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { Fragment, StrictMode, type ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { FeaturesRoot } from "../../app/config";
import { deleteUserText, userTextFor } from "../../app/user-text";
import { Providers, Signed, USER, fakeClient, fakeStorage } from "../settings/test-utils";
import { useChatFiles } from "./use-chat-files";

/** The socket that sends the message after the User left the chat. */
class FakeWebSocket {
  static all: FakeWebSocket[] = [];
  readyState = 0;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  constructor(readonly url: string) {
    FakeWebSocket.all.push(this);
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  send(data: string) {
    this.sent.push(data);
  }
  close() {
    this.readyState = 3;
  }
}
const frames = () =>
  FakeWebSocket.all.flatMap((ws) =>
    ws.sent.map((raw) => splitChatFiles((JSON.parse(raw) as { messages: [{ content: string }] }).messages[0].content)),
  );

const KEY = "bot.bot";
const picked = {
  name: "a.txt",
  size: 2,
  type: "text/plain",
  arrayBuffer: async () => new TextEncoder().encode("ok").buffer,
} as unknown as File;

beforeEach(() => {
  FakeWebSocket.all = [];
  vi.stubGlobal("WebSocket", FakeWebSocket);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** The User writes a message with one file, selects Send during the upload, and leaves the chat. */
async function sendAndLeave(quote?: Quote) {
  const storage = fakeStorage(new Map());
  const uploads: Array<{ id: string; resolve: () => void; reject: (error: Error) => void }> = [];
  const client = fakeClient({
    me: async () => ({ user: USER, bots: [] }),
    chatSocketUrl: (bot: string) => `ws://test/${bot}`,
    removeChatFile: async () => ({ ok: true }),
    uploadChatFile: (_bot: string, { id, name, mime, size }: ChatFile) =>
      new Promise((resolve, reject) => {
        uploads.push({ id, resolve: () => resolve({ id, name, mime, size }), reject });
      }),
  });
  const onSend = vi.fn();
  const openChat = async (Mode = StrictMode, open = true) => {
    const view = renderHook((props) => useChatFiles("bot", { draftKey: KEY, onSend, ...props }), {
      initialProps: { open },
      wrapper: ({ children }: { children: ReactNode }) => (
        <Mode>
          <Providers client={client}>
            <FeaturesRoot config={{ storage }}>
              <Signed>{children}</Signed>
            </FeaturesRoot>
          </Providers>
        </Mode>
      ),
    });
    await waitFor(() => expect(view.result.current).not.toBeNull());
    return view;
  };
  const chat = await openChat();
  const text = userTextFor(storage, USER.id);
  text.set(KEY, "Read this");
  await act(async () => chat.result.current.attach([picked]));
  act(() => chat.result.current.send({ text: "Read this", quote, kept: true }));
  expect(chat.result.current.sending).toBe(true);
  chat.unmount();
  return { storage, text, uploads, onSend, openChat };
}

it("sends the message one time when the User is on another page", async () => {
  const t = await sendAndLeave();
  await act(async () => t.uploads[0]!.resolve());
  await waitFor(() => expect(FakeWebSocket.all).toHaveLength(1));
  // The draft stays until the message really goes out.
  expect(t.text.get(KEY)).toBe("Read this");
  FakeWebSocket.all[0]!.open();
  expect(frames()).toEqual([{ text: "Read this", files: [expect.objectContaining({ id: t.uploads[0]!.id })] }]);
  expect(t.text.get(KEY)).toBeNull();

  const again = await t.openChat();
  expect(again.result.current).toMatchObject({ sending: false, files: [] });
  expect(t.onSend).not.toHaveBeenCalled();
  expect(frames()).toHaveLength(1);
});

it("sends the Quote with the message, and empties the Quote of the draft", async () => {
  const quote = { messageId: "m1", author: "bot", kind: "words", text: "Friday" } as const;
  const t = await sendAndLeave(quote);
  t.text.set(`${KEY}.quote`, JSON.stringify(quote));
  await act(async () => t.uploads[0]!.resolve());
  await waitFor(() => expect(FakeWebSocket.all).toHaveLength(1));
  FakeWebSocket.all[0]!.open();
  expect(JSON.parse(FakeWebSocket.all[0]!.sent[0]!)).toMatchObject({ forwardedProps: { duckbotQuote: quote } });
  expect(t.text.get(`${KEY}.quote`)).toBeNull();
});

it("gives the wait back to the chat when the User returns", async () => {
  const t = await sendAndLeave();
  const again = await t.openChat();
  expect(again.result.current).toMatchObject({ sending: true, files: [{ name: "a.txt", state: "uploading" }] });
  await act(async () => t.uploads[0]!.resolve());
  expect(t.onSend).toHaveBeenCalledOnce();
  expect(FakeWebSocket.all).toHaveLength(0);
  expect(t.uploads).toHaveLength(1);
});

it("sends one time when the User returns while the other socket connects", async () => {
  const t = await sendAndLeave();
  await act(async () => t.uploads[0]!.resolve());
  await waitFor(() => expect(FakeWebSocket.all).toHaveLength(1));
  await t.openChat();
  expect(t.onSend).toHaveBeenCalledOnce();
  FakeWebSocket.all[0]!.open();
  expect(frames()).toEqual([]);
});

it("does not lose the message when the User returns and leaves before the chat connects", async () => {
  const t = await sendAndLeave();
  await act(async () => t.uploads[0]!.resolve());
  const again = await t.openChat(StrictMode, false);
  expect(again.result.current.sending).toBe(true);
  expect(t.onSend).not.toHaveBeenCalled();
  again.unmount();
  await waitFor(() => expect(FakeWebSocket.all.length).toBeGreaterThan(0));
  for (const ws of FakeWebSocket.all) if (ws.readyState === 0) ws.open();
  expect(frames()).toHaveLength(1);

  const other = await sendAndLeave();
  await act(async () => other.uploads[0]!.resolve());
  const back = await other.openChat(StrictMode, false);
  back.rerender({ open: true });
  expect(other.onSend).toHaveBeenCalledOnce();
});

it("keeps the text and the failed file for the User who returns", async () => {
  const t = await sendAndLeave();
  await act(async () => t.uploads[0]!.reject(new Error("No answer")));
  // Strict Mode mounts two times, and a chat without a held message deletes its files when it goes away.
  const again = await t.openChat(Fragment);
  expect(again.result.current).toMatchObject({ sending: false, files: [{ state: "error" }] });
  expect(t.text.get(KEY)).toBe("Read this");
  expect(FakeWebSocket.all).toHaveLength(0);
  expect(t.onSend).not.toHaveBeenCalled();
});

it("sends nothing after sign-out", async () => {
  const early = await sendAndLeave();
  deleteUserText(early.storage, USER.id);
  await act(async () => early.uploads[0]!.resolve());
  expect(FakeWebSocket.all).toHaveLength(0);

  // Sign-out while the socket connects.
  const late = await sendAndLeave();
  await act(async () => late.uploads[0]!.resolve());
  await waitFor(() => expect(FakeWebSocket.all).toHaveLength(1));
  deleteUserText(late.storage, USER.id);
  FakeWebSocket.all[0]!.open();
  expect(frames()).toEqual([]);
  const next = await late.openChat();
  expect(next.result.current).toMatchObject({ sending: false, files: [] });
});
