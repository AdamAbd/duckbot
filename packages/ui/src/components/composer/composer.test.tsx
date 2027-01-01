// @vitest-environment jsdom
import type { Editor } from "@tiptap/core";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { Composer } from "./composer";
import type { ComposerProps } from "./composer.types";

beforeAll(() => {
  // jsdom has no layout; ProseMirror asks for rects when it scrolls the selection into view.
  const rect = { x: 0, y: 0, top: 0, left: 0, bottom: 0, right: 0, width: 0, height: 0, toJSON: () => ({}) };
  Range.prototype.getBoundingClientRect = () => rect as DOMRect;
  Range.prototype.getClientRects = () =>
    ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as never;
  Element.prototype.scrollIntoView = () => {};
  document.elementFromPoint = () => null;
  for (const name of ["collapseToEnd", "collapseToStart"] as const) {
    const original = Selection.prototype[name];
    Selection.prototype[name] = function (this: Selection) {
      if (this.rangeCount > 0) original.call(this);
    };
  }
});

afterEach(cleanup);

async function setup(props: Partial<ComposerProps> = {}) {
  const onSubmit = vi.fn();
  const view = render(<Composer onSubmit={onSubmit} {...props} />);
  const dom = await waitFor(() => {
    const el = view.container.querySelector<HTMLElement & { editor?: Editor }>(".tiptap");
    if (!el?.editor) throw new Error("editor not ready");
    return el;
  });
  const editor = dom.editor as Editor;
  /** Types like a keyboard: each character goes through input rules first. */
  const type = (text: string) =>
    act(() => {
      for (const ch of text) {
        const { from, to } = editor.state.selection;
        const handled = editor.view.someProp("handleTextInput", (f) =>
          f(editor.view, from, to, ch, () => editor.state.tr.insertText(ch, from, to)),
        );
        if (!handled) editor.view.dispatch(editor.state.tr.insertText(ch, from, to));
      }
    });
  const key = (k: string, init: KeyboardEventInit = {}) => act(() => void fireEvent.keyDown(dom, { key: k, ...init }));
  const update = (next: Partial<ComposerProps>) => view.rerender(<Composer onSubmit={onSubmit} {...props} {...next} />);
  return { onSubmit, dom, editor, type, key, update };
}

describe("Composer", () => {
  it("auto-formats markdown while typing", async () => {
    const { editor, type } = await setup();
    type("**bold** and `code`");
    expect(editor.getHTML()).toContain("<strong>bold</strong>");
    expect(editor.getHTML()).toContain("<code>code</code>");
    expect(editor.getMarkdown()).toBe("**bold** and `code`");
  });

  it("closes the open list with the first Esc, and removes the Quote with the second", async () => {
    const onRemoveQuote = vi.fn();
    const { type, key } = await setup({
      quote: { text: "Friday" },
      onRemoveQuote,
      mentionItems: [{ id: "gmail", label: "Gmail", group: "Apps" }],
    });
    type("@g");
    await screen.findByRole("option");
    key("Escape");
    expect(onRemoveQuote).not.toHaveBeenCalled();
    key("Escape");
    expect(onRemoveQuote).toHaveBeenCalledOnce();
  });

  it("turns `- ` into a list and Enter stays inside the list", async () => {
    const { editor, type, key, onSubmit } = await setup();
    type("- one");
    expect(editor.isActive("bulletList")).toBe(true);
    key("Enter");
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("supports Mod+B, Mod+I and Mod+E", async () => {
    const { editor, type, key } = await setup();
    key("b", { ctrlKey: true });
    type("a");
    key("b", { ctrlKey: true });
    key("i", { ctrlKey: true });
    type("b");
    key("i", { ctrlKey: true });
    key("e", { ctrlKey: true });
    type("c");
    expect(editor.getMarkdown()).toBe("**a***b*`c`");
  });

  it("keeps an Enter until Send is ready, and sends one time", async () => {
    const { editor, type, key, onSubmit, update } = await setup({ sendDisabled: true });
    type("hello");
    key("Enter");
    key("Enter");
    expect(onSubmit).not.toHaveBeenCalled();
    expect(editor.getMarkdown()).toBe("hello");
    update({ sendDisabled: false });
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith({ markdown: "hello", mentions: [] });
    expect(editor.isEmpty).toBe(true);
    update({ sendDisabled: true });
    update({ sendDisabled: false });
    expect(onSubmit).toHaveBeenCalledOnce();
  });

  it("does not send an early Enter after an edit", async () => {
    const { editor, type, key, onSubmit, update } = await setup({ sendDisabled: true });
    type("hello");
    key("Enter");
    type(" there");
    update({ sendDisabled: false });
    expect(onSubmit).not.toHaveBeenCalled();
    expect(editor.getMarkdown()).toBe("hello there");
  });

  it("Enter sends markdown and clears; Mod+Enter sends too", async () => {
    const { editor, type, key, onSubmit } = await setup();
    type("**hi** there");
    key("Enter");
    expect(onSubmit).toHaveBeenCalledWith({ markdown: "**hi** there", mentions: [] });
    expect(editor.isEmpty).toBe(true);
    type("again");
    key("Enter", { ctrlKey: true });
    expect(onSubmit).toHaveBeenLastCalledWith({ markdown: "again", mentions: [] });
  });

  describe.each(["enter", "mod-enter"] as const)("Send with %s", (sendWith) => {
    const send = sendWith === "enter" ? {} : { ctrlKey: true };

    it("sends with its key", async () => {
      const { type, key, onSubmit } = await setup({ sendWith });
      type("hi");
      key("Enter", send);
      expect(onSubmit).toHaveBeenCalledExactlyOnceWith({ markdown: "hi", mentions: [] });
    });

    it("Shift+Enter adds a new line in text, a list, a quote and a code block", async () => {
      for (const start of ["", "- ", "> ", "``` "]) {
        const { editor, type, key, onSubmit } = await setup({ sendWith });
        type(`${start}one`);
        key("Enter", { shiftKey: true });
        type("two");
        expect(editor.getText({ blockSeparator: "\n" }).trim()).toBe("one\ntwo");
        if (start === "- ") expect(editor.isActive("bulletList")).toBe(true);
        if (start === "> ") expect(editor.isActive("blockquote")).toBe(true);
        if (start === "``` ") expect(editor.isActive("codeBlock")).toBe(true);
        expect(onSubmit).not.toHaveBeenCalled();
        cleanup();
      }
    });

    it("Enter stays in a list and in a code block", async () => {
      for (const [start, node] of [
        ["- ", "bulletList"],
        ["``` ", "codeBlock"],
      ] as const) {
        const { editor, type, key, onSubmit } = await setup({ sendWith });
        type(`${start}one`);
        key("Enter");
        type("two");
        expect(editor.isActive(node)).toBe(true);
        expect(editor.getText({ blockSeparator: "\n" }).trim()).toMatch(/^one\n+two$/);
        expect(onSubmit).not.toHaveBeenCalled();
        cleanup();
      }
    });

    it("makes a code block from ``` and Enter", async () => {
      const { editor, type, key, onSubmit } = await setup({ sendWith });
      type("```ts");
      key("Enter");
      expect(editor.isActive("codeBlock", { language: "ts" })).toBe(true);
      expect(onSubmit).not.toHaveBeenCalled();
    });

    it("Enter selects a row of the open list, also with the send key", async () => {
      for (const init of [{}, { ctrlKey: true }]) {
        const { editor, type, key, onSubmit } = await setup({
          sendWith,
          mentionItems: [{ id: "gmail", label: "Gmail", group: "Apps" }],
        });
        type("@g");
        await screen.findByRole("option");
        key("Enter", init);
        expect(editor.getText()).toContain("@Gmail");
        expect(onSubmit).not.toHaveBeenCalled();
        cleanup();
      }
    });

    it("Enter that confirms a word of an input method does not send", async () => {
      const { editor, dom, type, key, onSubmit } = await setup({ sendWith });
      type("にほん");
      act(() => void fireEvent.compositionStart(dom));
      key("Enter", { isComposing: true, keyCode: 229 });
      key("Enter", { isComposing: true, keyCode: 229, ...send });
      expect(onSubmit).not.toHaveBeenCalled();
      expect(editor.getText()).toBe("にほん");
    });
  });

  it("with `mod-enter`, Enter adds a new line, and a new choice applies at once", async () => {
    const onSubmit = vi.fn();
    const view = render(<Composer onSubmit={onSubmit} sendWith="mod-enter" defaultValue="one" autoFocus />);
    const dom = await waitFor(() => {
      const el = view.container.querySelector<HTMLElement & { editor?: Editor }>(".tiptap");
      if (!el?.editor) throw new Error("editor not ready");
      return el;
    });
    const editor = dom.editor as Editor;
    act(() => void editor.commands.setTextSelection(4));
    act(() => void fireEvent.keyDown(dom, { key: "Enter" }));
    expect(onSubmit).not.toHaveBeenCalled();
    act(() => void editor.commands.insertContent("two"));
    expect(editor.getText({ blockSeparator: "\n" })).toBe("one\ntwo");
    view.rerender(<Composer onSubmit={onSubmit} sendWith="enter" defaultValue="one" autoFocus />);
    act(() => void fireEvent.keyDown(dom, { key: "Enter" }));
    expect(onSubmit).toHaveBeenCalledOnce();
  });

  it("does not send an empty message", async () => {
    const { key, onSubmit } = await setup();
    key("Enter");
    expect(onSubmit).not.toHaveBeenCalled();
    expect((screen.getByRole("button", { name: "Send" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("ArrowUp in an empty Composer edits the last User message", async () => {
    const onEditLast = vi.fn();
    const { key } = await setup({ onEditLast });
    key("ArrowUp");
    expect(onEditLast).toHaveBeenCalledTimes(1);
  });

  it("Running swaps Send for a round Stop", async () => {
    const onStop = vi.fn();
    await setup({ state: "running", onStop });
    expect(screen.queryByRole("button", { name: "Send" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(onStop).toHaveBeenCalledTimes(1);
  });

  const uploading = [{ id: "a", kind: "file" as const, name: "plan.pdf", state: "uploading" as const }];

  it("keeps the text when files are not ready, and empties when the message goes out", async () => {
    const onSubmit = vi.fn();
    const onCancelSend = vi.fn();
    const props = { onSubmit, onCancelSend, attachments: uploading, clearKey: 0 };
    const view = render(<Composer {...props} defaultValue="Read this" />);
    const dom = await waitFor(() => {
      const el = view.container.querySelector<HTMLElement & { editor?: Editor }>(".tiptap");
      if (!el?.editor) throw new Error("editor not ready");
      return el;
    });
    const now = vi.spyOn(Date, "now").mockReturnValue(10_000);
    try {
      const send = screen.getByRole("button", { name: "Send" });
      send.focus();
      fireEvent.click(send);
      expect(onSubmit).toHaveBeenCalledExactlyOnceWith({ markdown: "Read this", mentions: [], kept: true });

      view.rerender(<Composer {...props} sending={{ progress: 62 }} />);
      const cancel = screen.getByRole("button", { name: "Cancel send" });
      // The same button: a keyboard User keeps the focus.
      expect(document.activeElement).toBe(cancel);
      expect(screen.getByRole("progressbar", { name: "Uploading files" }).getAttribute("aria-valuenow")).toBe("62");
      act(() => void dom.editor!.commands.insertContent("more"));
      fireEvent.keyDown(dom, { key: "Enter" });
      expect(dom.textContent).toBe("Read this");
      expect(dom.getAttribute("aria-readonly")).toBe("true");
      expect(onSubmit).toHaveBeenCalledOnce();

      // The second click of a double click.
      fireEvent.click(cancel);
      expect(onCancelSend).not.toHaveBeenCalled();
      now.mockReturnValue(11_000);
      fireEvent.click(cancel);
      expect(onCancelSend).toHaveBeenCalledOnce();
    } finally {
      now.mockRestore();
    }
    view.rerender(<Composer {...props} />);
    expect(dom.textContent).toBe("Read this");
    act(() => void dom.editor!.commands.insertContent("!"));
    expect(dom.textContent).toContain("!");
    view.rerender(<Composer {...props} attachments={[]} clearKey={1} />);
    expect(dom.textContent).toBe("");
  });

  it("sends new text at once, and a double click sends one time without cancel or Stop", async () => {
    const onSubmit = vi.fn();
    const onStop = vi.fn();
    const onCancelSend = vi.fn();
    const props = { onSubmit, onStop, onCancelSend };
    const view = render(<Composer {...props} />);
    const dom = await waitFor(() => {
      const el = view.container.querySelector<HTMLElement & { editor?: Editor }>(".tiptap");
      if (!el?.editor) throw new Error("editor not ready");
      return el;
    });
    const write = (text: string) => act(() => void dom.editor!.commands.insertContent(text));
    const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
    const now = vi.spyOn(Date, "now").mockReturnValue(10_000);
    try {
      write("Hello");
      click("Send");
      write("Hello");
      now.mockReturnValue(10_100);
      click("Send");
      expect(onSubmit).toHaveBeenCalledTimes(2);

      // Send became Stop below the pointer. Ignored clicks do not make the time longer.
      view.rerender(<Composer {...props} state="running" />);
      for (const at of [10_200, 10_400, 10_590]) {
        now.mockReturnValue(at);
        click("Stop");
      }
      expect(onStop).not.toHaveBeenCalled();
      now.mockReturnValue(10_600);
      click("Stop");
      click("Stop");
      expect(onStop).toHaveBeenCalledTimes(2);

      // A double click on the cancel button does not send again, but new text goes out.
      now.mockReturnValue(20_000);
      view.rerender(<Composer {...props} attachments={uploading} sending={{}} />);
      click("Cancel send");
      view.rerender(<Composer {...props} attachments={uploading} />);
      click("Send");
      expect(onCancelSend).toHaveBeenCalledOnce();
      expect(onSubmit).toHaveBeenCalledTimes(2);
      write("New");
      click("Send");
      expect(onSubmit).toHaveBeenCalledTimes(3);
    } finally {
      now.mockRestore();
    }
  });

  it("turns Send off after a failed upload", async () => {
    await setup({ defaultValue: "Read", attachments: [{ ...uploading[0]!, state: "error" }] });
    expect((screen.getByRole("button", { name: "Send" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("offers both stops when the Bot works and a message waits", async () => {
    const onStop = vi.fn();
    const onCancelSend = vi.fn();
    await setup({ state: "running", attachments: uploading, sending: {}, onStop, onCancelSend });
    expect(screen.getByRole("progressbar", { name: "Uploading files" }).hasAttribute("aria-valuenow")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Cancel send" }));
    expect(onCancelSend).toHaveBeenCalledOnce();
    expect(onStop).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(onStop).toHaveBeenCalledOnce();
  });

  it("`@` opens the picker fed by props and inserts a mention", async () => {
    const { type, key, onSubmit } = await setup({
      mentionItems: [
        { id: "research", label: "Research Bot", group: "Bots", character: "research-bot" },
        { id: "code", label: "Code Bot", group: "Bots", character: "code-bot" },
      ],
    });
    type("Ask @res");
    await waitFor(() => expect(screen.getByText("Research Bot")).toBeTruthy());
    expect(screen.queryByText("Code Bot")).toBeNull();
    key("Enter");
    type("to check");
    key("Enter");
    expect(onSubmit).toHaveBeenCalledWith({
      markdown: "Ask @Research Bot to check",
      mentions: [{ trigger: "@", id: "research", label: "Research Bot" }],
    });
  });

  it("`/` sends the Skill slug, not its display name", async () => {
    const { type, key, onSubmit } = await setup({
      skillItems: [{ id: "weekly-review", label: "Weekly Review", group: "Skills" }],
    });
    type("/week");
    await waitFor(() => expect(screen.getByText("Weekly Review")).toBeTruthy());
    key("Enter");
    type("plan");
    key("Enter");
    expect(onSubmit).toHaveBeenCalledWith({
      markdown: "/weekly-review plan",
      mentions: [{ trigger: "/", id: "weekly-review", label: "Weekly Review" }],
    });
  });

  it("triple-backtick + Enter starts a code block instead of submitting", async () => {
    const { editor, type, key, onSubmit } = await setup();
    type("```ts");
    key("Enter");
    expect(onSubmit).not.toHaveBeenCalled();
    expect(editor.isActive("codeBlock", { language: "ts" })).toBe(true);
    expect(editor.getText().trim()).toBe("");
    type("const x = 1;");
    key("Enter", { ctrlKey: true });
    expect(onSubmit).toHaveBeenCalledWith({
      markdown: "```ts\nconst x = 1;\n```",
      mentions: [],
    });
  });

  it("Shift+Enter splits into a new paragraph so block input rules work", async () => {
    const { editor, type, key, onSubmit } = await setup();
    type("intro");
    key("Enter", { shiftKey: true });
    expect(onSubmit).not.toHaveBeenCalled();
    type("- item");
    expect(editor.isActive("bulletList")).toBe(true);
  });

  it("calls onChange with current markdown on edit and empty string on submit", async () => {
    const onChange = vi.fn();
    const { type, key } = await setup({ onChange });
    type("hello");
    expect(onChange).toHaveBeenLastCalledWith("hello");
    key("Enter");
    expect(onChange).toHaveBeenLastCalledWith("");
  });

  it("forwards pasted and dropped files of any supported type to onAttach and sets input accept", async () => {
    const onAttach = vi.fn();
    const { dom } = await setup({ onAttach });
    const input = document.querySelector<HTMLInputElement>('input[type="file"]');
    expect(input?.getAttribute("accept")).toBe(".txt,.md,.csv,.json,.pdf,image/png,image/jpeg,image/webp");

    const pdf = new File(["%PDF"], "spec.pdf", { type: "application/pdf" });
    const pasteEvent = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(pasteEvent, "clipboardData", { value: { files: [pdf], getData: () => "" } });
    act(() => void dom.dispatchEvent(pasteEvent));
    expect(onAttach).toHaveBeenCalledWith([pdf]);

    const txt = new File(["notes"], "notes.txt", { type: "text/plain" });
    const dropEvent = new Event("drop", { bubbles: true, cancelable: true });
    Object.defineProperty(dropEvent, "dataTransfer", { value: { files: [txt], getData: () => "" } });
    act(() => void dom.dispatchEvent(dropEvent));
    expect(onAttach).toHaveBeenLastCalledWith([txt]);
  });

  it("stops drop propagation so a parent drop target does not attach files twice", async () => {
    const onAttach = vi.fn();
    const onParentDrop = vi.fn();
    const { dom } = await setup({ onAttach });
    const elementFromPoint = vi.spyOn(document, "elementFromPoint").mockReturnValue(dom.firstElementChild ?? dom);
    document.body.addEventListener("drop", onParentDrop);
    try {
      const file = new File(["hello"], "hello.txt", { type: "text/plain" });
      const dropEvent = new Event("drop", { bubbles: true, cancelable: true });
      Object.defineProperty(dropEvent, "dataTransfer", { value: { files: [file], getData: () => "" } });
      const stopPropagation = vi.spyOn(dropEvent, "stopPropagation");
      act(() => void dom.dispatchEvent(dropEvent));
      expect(onAttach).toHaveBeenCalledTimes(1);
      expect(onAttach).toHaveBeenCalledWith([file]);
      expect(stopPropagation).toHaveBeenCalledTimes(1);
      expect(onParentDrop).not.toHaveBeenCalled();
    } finally {
      elementFromPoint.mockRestore();
      document.body.removeEventListener("drop", onParentDrop);
    }
  });
});

describe("Speak to type (#213)", () => {
  it("adds the words at the end of the text, one time, and never sends them", async () => {
    const onAdded = vi.fn();
    const onChange = vi.fn();
    const onSubmit = vi.fn();
    const props = { onAdded, onChange, onSubmit, defaultValue: "Move the **meeting**" };
    const view = render(<Composer {...props} />);
    const text = () =>
      view.container.querySelector<HTMLElement & { editor?: Editor }>(".tiptap")?.editor?.getMarkdown();
    await waitFor(() => expect(text()).toBe("Move the **meeting**"));
    view.rerender(<Composer {...props} addText="to Friday" />);
    await waitFor(() => expect(onAdded).toHaveBeenCalledOnce());
    view.rerender(<Composer {...props} addText="to Friday" />);
    expect(text()).toContain("to Friday");
    expect(text()?.match(/to Friday/g)).toHaveLength(1);
    expect(view.container.querySelector(".tiptap")?.textContent).toBe("Move the meeting to Friday");
    expect(onChange).toHaveBeenCalled();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it.each(["```\ncode\n```", "- one"])("adds the words below %j", async (defaultValue) => {
    const { editor } = await setup({ defaultValue, addText: "spoken words" });
    await waitFor(() => expect(editor.state.doc.lastChild?.textContent).toBe("spoken words"));
    expect(editor.state.doc.lastChild?.type.name).toBe("paragraph");
  });

  it("waits while the message waits for its files", async () => {
    const onAdded = vi.fn();
    const props = { onAdded, addText: "spoken words", attachments: [], onCancelSend: () => {} };
    const view = render(<Composer {...props} sending={{}} />);
    await screen.findByRole("textbox");
    expect(onAdded).not.toHaveBeenCalled();
    view.rerender(<Composer {...props} />);
    await waitFor(() => expect(onAdded).toHaveBeenCalledOnce());
    expect(screen.getByRole("textbox").textContent).toBe("spoken words");
  });

  it("replaces the Composer while the User speaks, and keeps its text", async () => {
    const onDone = vi.fn();
    const onCancel = vi.fn();
    const note = "OpenAI gets your recording.";
    const recording = {
      state: "recording",
      note,
      startedAt: Date.now() - 12_000,
      level: () => 0.5,
      onDone,
      onCancel,
    } as const;
    const view = render(<Composer defaultValue="My text" onMic={() => {}} dictation={recording} />);
    await waitFor(() => expect(view.container.querySelector(".tiptap")).toBeTruthy());
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("button", { name: "Send" })).toBeNull();
    expect(screen.getByText(note)).toBeTruthy();
    expect(screen.getByRole("timer").textContent).toBe("0:12");
    fireEvent.click(screen.getByRole("button", { name: "Write my words" }));
    expect(onDone).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalledOnce();
    view.rerender(<Composer defaultValue="My text" onMic={() => {}} />);
    expect(screen.getByRole("textbox").textContent).toBe("My text");
  });
});
