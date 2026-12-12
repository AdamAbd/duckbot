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
  return { onSubmit, dom, editor, type, key };
}

describe("Composer", () => {
  it("auto-formats markdown while typing", async () => {
    const { editor, type } = await setup();
    type("**bold** and `code`");
    expect(editor.getHTML()).toContain("<strong>bold</strong>");
    expect(editor.getHTML()).toContain("<code>code</code>");
    expect(editor.getMarkdown()).toBe("**bold** and `code`");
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
});
