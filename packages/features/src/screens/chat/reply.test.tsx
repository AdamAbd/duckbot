// @vitest-environment jsdom
import { ApiClientProvider, PlatformProvider, createBrowserPlatform } from "@duckbot/data";
import { splitChatFiles, withChatFiles, type ChatFile, type Quote } from "@duckbot/domain";
import { toast } from "@duckbot/ui";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { FeaturesRoot } from "../../app/config";
import { deleteUserText } from "../../app/user-text";
import { NavigationProvider, parseSearch, type Navigation } from "../../navigation";
import { RegistryOutlet } from "../../routes";
import { BOT, NOW, USER, fakeClient, fakeStorage, stubDom } from "../settings/test-utils";

type Editor = {
  view: { dispatch(tr: unknown): void };
  state: { tr: { insertText(text: string): unknown } };
};
interface Frame {
  messages: { content: string }[];
  forwardedProps: { duckbot?: { action: string }; duckbotQuote?: Quote };
}

class FakeWebSocket {
  static all: FakeWebSocket[] = [];
  readyState = 0;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  constructor(readonly url: string) {
    FakeWebSocket.all.push(this);
    setTimeout(() => {
      this.readyState = 1;
      act(() => this.onopen?.());
    });
  }
  send(data: string) {
    this.sent.push(data);
  }
  close() {
    this.readyState = 3;
  }
}

// Each test opens the full chat page, and the first one also loads it.
vi.setConfig({ testTimeout: 20_000 });

const scrolled = vi.fn();
beforeAll(() => {
  stubDom();
  Range.prototype.getBoundingClientRect = () => new DOMRect();
  Range.prototype.getClientRects = () =>
    ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as never;
  document.elementFromPoint = () => null;
  const { collapseToEnd } = Selection.prototype;
  Selection.prototype.collapseToEnd = function (this: Selection) {
    if (this.rangeCount > 0) collapseToEnd.call(this);
  };
});
let storage = fakeStorage(new Map());
beforeEach(() => {
  storage = fakeStorage(new Map());
  FakeWebSocket.all = [];
  vi.stubGlobal("WebSocket", FakeWebSocket);
});
afterEach(async () => {
  act(() => void toast.dismiss());
  await act(() => new Promise((done) => setTimeout(done, 300)));
  cleanup();
  deleteUserText(storage, USER.id);
  vi.unstubAllGlobals();
});

const message = (id: string, role: "user" | "assistant", content: string, quote?: Quote) => ({
  id,
  role,
  parts: [{ type: "text", content, ...(quote ? { quote } : {}) }],
  runId: null,
  delivery: "sent",
  createdAt: NOW,
});
const HISTORY = [
  message("m1", "user", "Find a time with Sam."),
  message("m2", "assistant", "**Sam** is free on Friday.\n\nShould I send an invite?"),
];
const SAM: Quote = { messageId: "m2", author: "bot", kind: "message", text: "Sam is free on Friday." };

async function openChat(
  messages: object[] = HISTORY,
  { user = {}, turns = [] as object[], search = "", around = [] as object[] } = {},
) {
  const uploads: (() => Promise<void>)[] = [];
  const client = fakeClient({
    me: async () => ({ user: { ...USER, ...user }, bots: [BOT] }),
    listBots: async () => [BOT],
    chatSocketUrl: () => "ws://test",
    listMessages: async (_bot: string, _thread: string, page: string) => (page === "around:m2" ? around : messages),
    listTurns: async () => turns,
    listApprovals: async () => [],
    listCodingRuns: async () => [],
    removeChatFile: async () => ({ ok: true }),
    uploadChatFile: (_bot: string, { id, name, mime, size }: ChatFile) =>
      new Promise((resolve) => {
        uploads.push(() => act(async () => resolve({ id, name, mime, size })));
      }),
  } as never);
  const nav: Navigation = {
    pathname: "/chat/chief-of-staff",
    search: parseSearch(search),
    hash: "",
    navigate: () => {},
    back: () => {},
  };
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const page = (focused: boolean) => (
    <QueryClientProvider client={qc}>
      <ApiClientProvider client={client}>
        <PlatformProvider platform={createBrowserPlatform()}>
          <NavigationProvider value={{ ...nav, focused }}>
            <FeaturesRoot config={{ storage }}>
              <RegistryOutlet />
            </FeaturesRoot>
          </NavigationProvider>
        </PlatformProvider>
      </ApiClientProvider>
    </QueryClientProvider>
  );
  const view = render(page(true));
  const editor = () => view.container.querySelector<HTMLElement & { editor?: Editor }>(".tiptap")!;
  await waitFor(() => expect(editor()?.editor).toBeTruthy());
  await waitFor(() => expect(view.container.querySelectorAll('[data-slot="message-actions"]').length).toBeTruthy());
  const press = (target: Element, key: string, init = {}) =>
    act(async () => void fireEvent.keyDown(target, { key, ...init }));
  return {
    view,
    focus: (focused: boolean) => view.rerender(page(focused)),
    uploads,
    editor,
    text: () => editor().textContent,
    type: (text: string) =>
      act(() => {
        const e = editor().editor!;
        e.view.dispatch(e.state.tr.insertText(text));
      }),
    paste: (name: string) =>
      act(
        async () =>
          void fireEvent.paste(editor(), {
            clipboardData: {
              files: [new File(["x"], name, { type: "text/plain" })],
              getData: () => "",
              types: ["Files"],
            },
          }),
      ),
    press,
    /** `R` on the message at this place in the thread. */
    reply: (at: number) => press(view.container.querySelectorAll('[data-slot="message-actions"]')[at]!, "r"),
    /** The Quote in the Composer. */
    quote: () => view.container.querySelector('[data-slot="composer"] [data-slot="quote"] .truncate')?.textContent,
    sent: () =>
      FakeWebSocket.all
        .flatMap((ws) => ws.sent)
        .map((raw) => JSON.parse(raw) as Frame)
        .filter((f) => f.messages)
        .map((f) => ({ text: splitChatFiles(f.messages[0]!.content).text, quote: f.forwardedProps.duckbotQuote })),
  };
}

it("shows the latest draft when Back reveals an earlier screen for the same conversation", async () => {
  const earlier = await openChat();
  earlier.type("First draft");
  await waitFor(() => expect(storage.keys().some((key) => storage.get(key) === "First draft")).toBe(true));
  earlier.focus(false);
  const newer = await openChat();
  await waitFor(() => expect(newer.text()).toBe("First draft"));
  newer.type(" revised");
  const latest = newer.text();
  expect(latest).toContain("revised");
  newer.view.unmount();
  earlier.focus(true);
  await waitFor(() => expect(earlier.text()).toBe(latest));
});

it("replies with the keyboard only: R, Esc, a second Reply, and Enter", async () => {
  const c = await openChat();
  c.type("Can we do 15:00?");
  await c.reply(1);
  expect(c.quote()).toBe("Sam is free on Friday.");
  await waitFor(() => expect(document.activeElement).toBe(c.editor()));
  await c.press(c.editor(), "Escape");
  expect(c.quote()).toBeUndefined();
  expect(c.text()).toBe("Can we do 15:00?");
  await c.reply(1);
  await c.reply(0);
  expect(c.quote()).toBe("Find a time with Sam.");
  await c.reply(1);
  await c.press(c.editor(), "Enter");
  await waitFor(() => expect(c.sent()).toEqual([{ text: "Can we do 15:00?", quote: SAM }]));
  expect(c.quote()).toBeUndefined();
  // The message that the server does not have yet shows its Quote, and has no Reply.
  const sentQuote = await screen.findByRole("button", { name: /Reply to\s*Sam is free on Friday\./ });
  expect(sentQuote).toBeTruthy();
  c.type("Next");
  await c.press(c.editor(), "Enter");
  await waitFor(() => expect(c.sent().at(-1)).toEqual({ text: "Next", quote: undefined }));
});

it("removes the Quote with its button, and gives the focus back to the text", async () => {
  const c = await openChat();
  c.type("Hi");
  await c.reply(1);
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Remove quote" })));
  expect(c.quote()).toBeUndefined();
  expect(c.text()).toBe("Hi");
  await waitFor(() => expect(document.activeElement).toBe(c.editor()));
});

it("quotes the names of a message with only files", async () => {
  const file: ChatFile = { id: "00000000-0000-4000-8000-000000000001", name: "plan.txt", mime: "text/plain", size: 2 };
  const c = await openChat([message("m1", "user", withChatFiles("", [file]))]);
  await c.reply(0);
  expect(c.quote()).toBe("plan.txt");
});

it("goes to the original message, and is not a link when that message is gone", async () => {
  const c = await openChat([
    ...HISTORY,
    message("m3", "user", "Yes", SAM),
    message("m4", "user", "And this?", { ...SAM, messageId: "gone", text: "An older reply" }),
  ]);
  await screen.findByText("An older reply");
  expect(screen.queryByRole("button", { name: /An older reply/ })).toBeNull();
  const viewport = c.view.container.querySelector<HTMLElement>('[data-slot="message-scroller-viewport"]')!;
  viewport.scrollTo = scrolled as never;
  // jsdom has no layout, so put the original message out of view.
  for (const el of c.view.container.querySelectorAll('[data-slot="message-scroller-item"]'))
    el.getBoundingClientRect = () => new DOMRect(0, 900, 300, 40);
  fireEvent.click(screen.getByRole("button", { name: /Reply to\s*Sam is free/ }));
  await waitFor(() => expect(scrolled).toHaveBeenCalled());
});

it("keeps the Quote of a draft after a reload", async () => {
  const c = await openChat();
  await c.reply(1);
  cleanup();
  const again = await openChat();
  expect(again.quote()).toBe("Sam is free on Friday.");
  deleteUserText(storage, USER.id);
  cleanup();
  expect((await openChat()).quote()).toBeUndefined();
});

it("keeps the Quote with a message that waits for its files", async () => {
  const c = await openChat();
  await c.reply(1);
  await c.paste("a.txt");
  await waitFor(() => expect(c.uploads).toHaveLength(1));
  c.type("Read this");
  await c.press(c.editor(), "Enter");
  expect(c.sent()).toEqual([]);
  // During the wait, the Quote does not change.
  await c.press(c.editor(), "Escape");
  await c.reply(0);
  expect(await screen.findByText("Couldn't reply")).toBeTruthy();
  expect(c.quote()).toBe("Sam is free on Friday.");
  await c.uploads[0]!();
  await waitFor(() => expect(c.sent()).toEqual([{ text: "Read this", quote: SAM }]));
  await waitFor(() => expect(c.quote()).toBeUndefined());
});

it("Edit keeps the Quote of the message, and the draft keeps its own", async () => {
  const c = await openChat([HISTORY[1]!, message("m3", "user", "Yes", SAM)]);
  await c.reply(1);
  expect(c.quote()).toBe("Yes");
  await c.press(c.editor(), "ArrowUp");
  await waitFor(() => expect(c.text()).toBe("Yes"));
  expect(c.quote()).toBe("Sam is free on Friday.");
  await c.press(c.editor(), "Enter");
  await waitFor(() => expect(c.sent()).toEqual([{ text: "Yes", quote: SAM }]));
  await waitFor(() => expect(c.quote()).toBe("Yes"));
  await c.press(c.editor(), "ArrowUp");
  await waitFor(() => expect(c.text()).toBe("Yes"));
  await c.press(c.editor(), "Escape");
  await c.press(c.editor(), "Enter");
  await waitFor(() => expect(c.sent().at(-1)).toEqual({ text: "Yes", quote: undefined }));
});

describe("Settings > General", () => {
  it("uses the send key of the User in the chat and in the edit of a sent message", async () => {
    const c = await openChat([message("m3", "user", "Yes")], { user: { sendWith: "mod-enter" } });
    c.type("One");
    await c.press(c.editor(), "Enter");
    c.type("Two");
    expect(c.sent()).toEqual([]);
    await c.press(c.editor(), "Enter", { ctrlKey: true });
    await waitFor(() => expect(c.sent()).toEqual([{ text: "One\n\nTwo", quote: undefined }]));
    // The server of this test never confirms the message, so the chat would show it again.
    deleteUserText(storage, USER.id);
    cleanup();

    const edit = await openChat([message("m3", "user", "Yes")], { user: { sendWith: "mod-enter" } });
    await edit.press(edit.editor(), "ArrowUp");
    await waitFor(() => expect(edit.text()).toBe("Yes"));
    const before = edit.sent().length;
    await edit.press(edit.editor(), "Enter");
    expect(edit.sent()).toHaveLength(before);
    await edit.press(edit.editor(), "Enter", { ctrlKey: true });
    await waitFor(() => expect(edit.sent()).toHaveLength(before + 1));
  });

  it.each([true, false])("shows the steps of a finished reply only in Advanced Mode (%s)", async (advancedMode) => {
    const messages = [
      { ...message("m1", "user", "Check my mail"), runId: "r1" },
      { ...message("m2", "assistant", "Nothing new."), runId: "r1" },
    ];
    const step = { id: "s1", runId: "r1", label: "Checked Gmail", status: "done", startedAt: NOW, endedAt: NOW };
    const turns = [
      { runId: "r1", threadId: "main", status: "done", origin: "chat", startedAt: NOW, endedAt: NOW, steps: [step] },
    ];
    const c = await openChat(messages, { user: { advancedMode }, turns });
    await screen.findByText("Nothing new.");
    if (advancedMode) await screen.findByText(/^Worked for/);
    else expect(c.view.queryByText(/^Worked for/)).toBeNull();
  });
});

it.each(["Quote", "link"])("opens a message outside the latest page from a %s", async (source) => {
  const latest = [{ ...message("m3", "user", "Yes", SAM), seq: 99, hasOlder: true }];
  const around = [{ ...message("m2", "assistant", "Original answer"), seq: 2, hasNewer: true }];
  await openChat(latest, { around, search: source === "link" ? "?message=m2" : "" });
  if (source === "Quote") fireEvent.click(await screen.findByRole("button", { name: /Reply to\s*Sam is free/ }));
  expect(await screen.findByText("Original answer")).toBeTruthy();
  fireEvent.click(await screen.findByRole("button", { name: "Return to latest" }));
  expect(await screen.findByText("Yes")).toBeTruthy();
});
