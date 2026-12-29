// @vitest-environment jsdom
import { ApiClientProvider, PlatformProvider, createBrowserPlatform } from "@duckbot/data";
import { fileNameParts, splitChatFiles, withFileNames, type ChatFile } from "@duckbot/domain";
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

beforeAll(() => {
  stubDom();
  const rect = { x: 0, y: 0, top: 0, left: 0, bottom: 0, right: 0, width: 0, height: 0, toJSON: () => ({}) };
  Range.prototype.getBoundingClientRect = () => rect as DOMRect;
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
  // Toasts are global. Close them while the Toaster is there.
  act(() => void toast.dismiss());
  await act(() => new Promise((done) => setTimeout(done, 300)));
  cleanup();
  deleteUserText(storage, USER.id);
  vi.unstubAllGlobals();
});

const pick = (name: string) => new File([name], name, { type: "text/plain" });

/** Each upload waits for `resolve`. */
async function openChat(history: string[] = [], methods: Parameters<typeof fakeClient>[0] = {}) {
  const uploads: { id: string; resolve: () => Promise<void> }[] = [];
  const removeChatFile = vi.fn(async (_bot: string, _id: string) => ({ ok: true }));
  const messages = history.map((content, i) => ({
    id: `m${i}`,
    role: "user",
    parts: [{ type: "text", content }],
    runId: null,
    delivery: "sent",
    createdAt: NOW,
  }));
  const client = fakeClient({
    me: async () => ({ user: USER, bots: [BOT] }),
    listBots: async () => [BOT],
    chatSocketUrl: () => "ws://test",
    messages: async () => messages,
    listMessages: async () => messages,
    listTurns: async () => [],
    listApprovals: async () => [],
    codingRuns: async () => [],
    listCodingRuns: async () => [],
    removeChatFile,
    uploadChatFile: (_bot: string, { id, name, mime, size }: ChatFile) =>
      new Promise((resolve) => {
        uploads.push({ id, resolve: () => act(async () => resolve({ id, name, mime, size })) });
      }),
    ...methods,
  } as never);
  const url = new URL("http://test/chat/chief-of-staff");
  const nav: Navigation = {
    pathname: url.pathname,
    search: parseSearch(""),
    hash: "",
    navigate: () => {},
    back: () => {},
  };
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const view = render(
    <QueryClientProvider client={qc}>
      <ApiClientProvider client={client}>
        <PlatformProvider platform={createBrowserPlatform()}>
          <NavigationProvider value={nav}>
            <FeaturesRoot config={{ storage }}>
              <RegistryOutlet />
            </FeaturesRoot>
          </NavigationProvider>
        </PlatformProvider>
      </ApiClientProvider>
    </QueryClientProvider>,
  );
  const editor = () => view.container.querySelector<HTMLElement & { editor?: Editor }>(".tiptap")!;
  await waitFor(() => expect(editor()?.editor).toBeTruthy());
  const type = (text: string) =>
    act(() => {
      const e = editor().editor!;
      e.view.dispatch(e.state.tr.insertText(text));
    });
  return {
    view,
    uploads,
    removeChatFile,
    text: () => editor().textContent,
    type,
    paste: (...files: File[]) =>
      act(
        async () => void fireEvent.paste(editor(), { clipboardData: { files, getData: () => "", types: ["Files"] } }),
      ),
    /** `@` and the row with this place in the list. */
    async name(row: number) {
      type("@");
      const options = await screen.findAllByRole("option");
      fireEvent.click(options[row]!);
    },
    click: (name: string) => act(async () => void fireEvent.click(await screen.findByRole("button", { name }))),
    enter: () => act(async () => void fireEvent.keyDown(editor(), { key: "Enter" })),
    /** The messages that went out, in parts. A File Name is the id of its file. */
    sent: () =>
      FakeWebSocket.all
        .flatMap((ws) => ws.sent)
        .flatMap((raw) => {
          const last = (JSON.parse(raw) as { messages?: { content?: string }[] }).messages?.at(-1)?.content;
          if (typeof last !== "string") return [];
          const { text, files } = splitChatFiles(last);
          return [fileNameParts(text, files).map((p) => (typeof p === "string" ? p : p.id))];
        }),
  };
}

it("sends the name at its position, for the correct one of two files with the same name", async () => {
  const c = await openChat();
  await c.paste(pick("plan.txt"), pick("plan.txt"));
  await waitFor(() => expect(c.uploads).toHaveLength(2));
  c.type("Is ");
  await c.name(1);
  c.type("newer?");
  // The upload still runs: the message waits with its names.
  await c.enter();
  expect(c.sent()).toEqual([]);
  expect(c.text()).toBe("Is plan.txt newer?");
  await c.uploads[0]!.resolve();
  await c.uploads[1]!.resolve();
  await waitFor(() => expect(c.sent()).toEqual([["Is ", c.uploads[1]!.id, " newer?"]]));
});

it("removes the name with the file, and Undo restores both one time", async () => {
  const c = await openChat();
  await c.paste(pick("a.txt"));
  await waitFor(() => expect(c.uploads).toHaveLength(1));
  c.type("Does ");
  await c.name(0);
  c.type("match?");
  await c.uploads[0]!.resolve();
  await c.click("Remove a.txt");
  expect(c.text()).toBe("Does match?");
  expect(await screen.findByText("a.txt removed")).toBeTruthy();
  expect(c.removeChatFile).not.toHaveBeenCalled();
  await c.click("Undo");
  expect(c.text()).toBe("Does a.txt match?");
  expect(screen.getAllByRole("button", { name: "Remove a.txt" })).toHaveLength(1);
  await c.enter();
  await waitFor(() => expect(c.sent()).toEqual([["Does ", c.uploads[0]!.id, " match?"]]));
  expect(c.removeChatFile).not.toHaveBeenCalled();
});

it("takes Undo away when the message went out, and deletes the file", async () => {
  const c = await openChat();
  await c.paste(pick("b.txt"));
  await waitFor(() => expect(c.uploads).toHaveLength(1));
  c.type("Hi ");
  await c.name(0);
  await c.uploads[0]!.resolve();
  await c.click("Remove b.txt");
  await screen.findByRole("button", { name: "Undo" });
  await c.enter();
  await waitFor(() => expect(c.sent()).toEqual([["Hi"]]));
  await waitFor(() => expect(screen.queryByRole("button", { name: "Undo" })).toBeNull());
  expect(c.removeChatFile).toHaveBeenCalledExactlyOnceWith("chief-of-staff", c.uploads[0]!.id);
});

it("keeps the names after Cancel, and as plain text after a reload", async () => {
  const c = await openChat();
  await c.paste(pick("c_1.txt"));
  await waitFor(() => expect(c.uploads).toHaveLength(1));
  c.type("Read ");
  await c.name(0);
  await c.enter();
  await waitFor(() => expect(screen.getByRole("button", { name: "Cancel send" })).toBeTruthy());
  await act(() => new Promise((r) => setTimeout(r, 550)));
  await c.click("Cancel send");
  expect(c.view.container.querySelector(".db-mention")?.textContent).toBe("c_1.txt");
  cleanup();
  const again = await openChat();
  expect(again.text()?.trim()).toBe("Read c_1.txt");
  expect(again.view.container.querySelector(".db-mention")).toBeNull();
  await again.enter();
  await waitFor(() => expect(again.sent()).toEqual([["Read c_1.txt"]]));
});

it("Edit keeps the File Names of a sent message, and tells why a pasted file is not added", async () => {
  const file = (n: number): ChatFile => ({
    id: `00000000-0000-4000-8000-00000000000${n}`,
    name: "a [x](y).txt",
    mime: "text/plain",
    size: 2,
  });
  const parts = ["Is ", { id: file(2).id }, " newer than ", { id: file(1).id }, "?"];
  const c = await openChat([withFileNames(parts, [file(1), file(2)])]);
  expect(await screen.findAllByRole("button", { name: file(1).name })).toHaveLength(2);
  await act(async () => void fireEvent.keyDown(c.view.container.querySelector(".tiptap")!, { key: "ArrowUp" }));
  await waitFor(() => expect(c.view.container.querySelectorAll(".db-mention")).toHaveLength(2));
  await c.paste(pick("late.txt"));
  expect(await screen.findByText("Send or cancel your edit first.")).toBeTruthy();
  expect(c.uploads).toHaveLength(0);
  await c.enter();
  await waitFor(() => expect(c.sent().at(-1)).toEqual(["Is ", file(2).id, " newer than ", file(1).id, "?"]));
});

it("ends Undo when an edit starts, because the Composer with the position is gone", async () => {
  const sent: ChatFile = { id: "00000000-0000-4000-8000-000000000001", name: "s.txt", mime: "text/plain", size: 2 };
  const c = await openChat([withFileNames(["Old ", { id: sent.id }], [sent])]);
  await screen.findByRole("button", { name: "s.txt" });
  await c.paste(pick("a.txt"));
  await waitFor(() => expect(c.uploads).toHaveLength(1));
  await c.uploads[0]!.resolve();
  await c.name(0);
  await c.click("Remove a.txt");
  await screen.findByRole("button", { name: "Undo" });
  await act(async () => void fireEvent.keyDown(c.view.container.querySelector(".tiptap")!, { key: "ArrowUp" }));
  await waitFor(() => expect(screen.queryByRole("button", { name: "Undo" })).toBeNull());
  expect(c.text()).toBe("Old s.txt");
  expect(c.removeChatFile).toHaveBeenCalledExactlyOnceWith("chief-of-staff", c.uploads[0]!.id);
});

describe("with the project picker open", () => {
  const desktop = {
    getBotSettings: async () => ({
      execution: "desktop",
      desktopId: null,
      workingFolder: null,
      mode: "simple",
      brain: { agent: "codex" },
    }),
    getModelSlots: async () => ({}),
  };
  async function openPicker() {
    const c = await openChat([], desktop as never);
    await c.paste(pick("a.txt"));
    await waitFor(() => expect(c.uploads).toHaveLength(1));
    await c.uploads[0]!.resolve();
    c.type("Fix the bug in ");
    await c.name(0);
    c.type("now");
    await c.enter();
    await screen.findByRole("button", { name: "Cancel" });
    expect(c.text()).toBe("");
    await c.click("Remove a.txt");
    await screen.findByRole("button", { name: "Undo" });
    return c;
  }

  it("Undo keeps the file and its name", async () => {
    const c = await openPicker();
    await c.click("Undo");
    await c.click("Cancel");
    await waitFor(() => expect(c.text()).toBe("Fix the bug in a.txt now"));
    expect(c.view.container.querySelector(".db-mention")?.textContent).toBe("a.txt");
    expect(c.removeChatFile).not.toHaveBeenCalled();
  });

  it("without Undo, the text comes back without the name", async () => {
    const c = await openPicker();
    await c.click("Cancel");
    await waitFor(() => expect(c.text()).toBe("Fix the bug in now"));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Undo" })).toBeNull());
    expect(c.removeChatFile).toHaveBeenCalledOnce();
  });
});

it("asks for a project on the Desktop of the Model Slot, and remembers it without a change of `Runs on`", async () => {
  const [A, B] = [`dsk_${"0".repeat(25)}1`, `dsk_${"0".repeat(25)}2`];
  const mac = (id: string, name: string, path: string) => ({
    id,
    name,
    presence: "online",
    folders: [{ path, name: "app" }],
    agents: [],
  });
  const updateBotSettings = vi.fn(async () => ({}));
  const c = await openChat([], {
    getBotSettings: async () => ({
      execution: "cloud",
      desktopId: A,
      workingFolder: "/a/app",
      mode: "simple",
      brain: { agent: "codex", agentComputer: B },
    }),
    getModelSlots: async () => ({}),
    getComputers: async () => ({ desktops: [mac(A, "A", "/a/app"), mac(B, "B", "/b/app")] }),
    updateBotSettings,
  } as never);
  c.type("Fix the bug");
  await c.enter();
  await c.click("Remember for this Bot");
  await c.click("/b/app");
  await waitFor(() =>
    expect(updateBotSettings).toHaveBeenCalledExactlyOnceWith("chief-of-staff", {
      projectFolder: { desktopId: B, folder: "/b/app" },
    }),
  );
});

it("sends text of the User that looks like a File Name", async () => {
  const c = await openChat();
  c.type("Use [[file:abc:notes]] now");
  await c.enter();
  await waitFor(() => expect(c.sent()).toEqual([["Use [[file:abc:notes]] now"]]));
});
