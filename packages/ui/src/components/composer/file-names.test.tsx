// @vitest-environment jsdom
import { closeHistory } from "@tiptap/pm/history";
import type { Editor } from "@tiptap/core";
import { act, cleanup, createEvent, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { Composer } from "./composer";
import type { ComposerProps } from "./composer.types";
import { fileNameToken, splitFileNames } from "./file-names";
import type { PickerItem } from "./picker.types";

beforeAll(() => {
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

/** A UUID for a short name. */
const uuid = (key: string) => `00000000-0000-4000-8000-00000000000${key}`;
const file = (key: string, label = `${key}.pdf`): PickerItem => ({
  id: uuid(key),
  label,
  description: "PDF · 1 KB",
  group: "Files in this message",
  file: "file",
});
const bot: PickerItem = { id: "research", label: "Research Bot", group: "Bots" };
const token = (key: string, name = `${key}.pdf`) => fileNameToken({ id: uuid(key), name });
const tiles = (items: readonly PickerItem[]) =>
  items.flatMap((i) => (i.file ? [{ id: i.id, kind: "file" as const, name: i.label }] : []));

async function setup(items: PickerItem[], props: Partial<ComposerProps> = {}) {
  const onSubmit = vi.fn();
  const ui = (now: PickerItem[], more: Partial<ComposerProps> = {}) => (
    <Composer onSubmit={onSubmit} mentionItems={now} attachments={tiles(now)} {...props} {...more} />
  );
  const view = render(ui(items));
  const dom = await waitFor(() => {
    const el = view.container.querySelector<HTMLElement & { editor?: Editor }>(".tiptap");
    if (!el?.editor) throw new Error("editor not ready");
    return el;
  });
  const editor = dom.editor!;
  return {
    onSubmit,
    dom,
    editor,
    show: (now: PickerItem[], more?: Partial<ComposerProps>) => view.rerender(ui(now, more)),
    type: (text: string) => act(() => editor.view.dispatch(editor.state.tr.insertText(text))),
    text: () => dom.textContent,
    markdown: () => editor.getMarkdown(),
  };
}

describe("File Names in the Composer", () => {
  it("shows the files first, then Bots, and `@` puts the name in the text", async () => {
    const c = await setup([file("a"), file("b"), bot]);
    c.type("Does @");
    const options = await screen.findAllByRole("option");
    expect(options.map((o) => o.textContent)).toEqual(["a.pdfPDF · 1 KB", "b.pdfPDF · 1 KB", "Research Bot"]);
    act(() => void fireEvent.keyDown(c.dom, { key: "Enter" }));
    c.type("match?");
    expect(c.text()).toBe("Does a.pdf match?");
    act(() => void fireEvent.keyDown(c.dom, { key: "Enter" }));
    expect(c.onSubmit).toHaveBeenCalledWith({ markdown: `Does ${token("a")} match?`, mentions: [] });
  });

  it("adds no name by itself when a file comes", async () => {
    const c = await setup([bot], { defaultValue: "Read" });
    c.show([file("a"), bot]);
    expect(c.text()).toBe("Read");
  });

  it("a tile dropped on the text gives the same result as `@`", async () => {
    const c = await setup([file("a"), bot], { defaultValue: "Read" });
    const tile = document.querySelector('[data-slot="attachment-tile"]')!;
    const data = { setData: vi.fn(), effectAllowed: "" };
    fireEvent.dragStart(tile, { dataTransfer: data });
    // jsdom has no layout: the pointer is after "Read".
    c.editor.view.posAtCoords = () => ({ pos: 5, inside: 0, affinity: 1 });
    act(
      () =>
        void fireEvent(c.dom, createEvent.drop(c.dom, { dataTransfer: { files: [], types: [], getData: () => "" } })),
    );
    expect(c.markdown().trim()).toBe(`Read ${token("a")}`);
    // A drag that ended elsewhere adds nothing later.
    fireEvent.dragStart(tile, { dataTransfer: data });
    fireEvent.dragEnd(tile);
    act(
      () =>
        void fireEvent(c.dom, createEvent.drop(c.dom, { dataTransfer: { files: [], types: [], getData: () => "" } })),
    );
    expect(c.markdown().trim()).toBe(`Read ${token("a")}`);
  });

  it("removes the name with its file, and puts it back one time at the same position", async () => {
    const c = await setup([file("a"), file("b")], { defaultValue: `Does ${token("a")} match ${token("b")}?` });
    c.show([file("b")]);
    expect(c.text()).toBe("Does match b.pdf?");
    // The User writes before the position. The name still returns to its place.
    act(() => void c.editor.commands.insertContentAt(1, "Now: "));
    c.show([file("a"), file("b")]);
    expect(c.markdown()).toBe(`Now: Does ${token("a")} match ${token("b")}?`);
    c.show([file("a"), file("b"), bot]);
    expect(c.text()).toBe("Now: Does a.pdf match b.pdf?");
  });

  it("puts two names back in their order, for each order of Undo", async () => {
    const both = `${token("a")} ${token("b")} x`;
    for (const [first, second] of [
      ["a", "b"],
      ["b", "a"],
    ] as const) {
      const c = await setup([file("a"), file("b")], { defaultValue: both });
      c.show([file(second)]);
      c.show([]);
      expect(c.text()).toBe("x");
      c.show([file(first)]);
      c.show([file("a"), file("b")]);
      expect(c.markdown()).toBe(both);
      cleanup();
    }
  });

  it("points to the correct one of two files with the same name", async () => {
    const same = [file("a", "plan.pdf"), file("b", "plan.pdf")];
    const c = await setup(same, { defaultValue: `${token("a", "plan.pdf")} or ${token("b", "plan.pdf")}` });
    c.show([same[1]!]);
    expect(splitFileNames(c.markdown())).toEqual(["or ", { id: uuid("b"), name: "plan.pdf" }]);
  });

  it("also changes the locked text of a message that waits", async () => {
    const c = await setup([file("a")], { defaultValue: `Read ${token("a")} now`, sending: {} });
    c.show([]);
    expect(c.text()).toBe("Read now");
    c.show([file("a")]);
    expect(c.text()).toBe("Read a.pdf now");
  });

  it("Undo of the text does not bring back the name of a file that is gone", async () => {
    const c = await setup([file("a")], { defaultValue: `Read ${token("a")}` });
    act(() => void c.editor.commands.clearContent());
    c.show([]);
    act(() => void c.editor.commands.undo());
    expect(c.text()).toBe("Read a.pdf");
    expect(c.markdown()).not.toContain("[[file:");
  });

  it("a draft without its files keeps the names as plain text", async () => {
    const name = "a_b [x](y) *c* <b>&.pdf";
    const c = await setup([bot], { defaultValue: `Read ${token("a", name)} now` });
    expect(c.text()).toBe(`Read ${name} now`);
    expect(c.dom.querySelector("a,b,em,.db-mention")).toBeNull();
  });

  it.each(["a [b](c).pdf", 'say "hi" & <img src=x>.pdf', "🦆 *b* `c` _d_ ~e~.pdf", "50% (1)!'.pdf"])(
    "keeps the name %s",
    async (name) => {
      const c = await setup([file("a", name)], { defaultValue: `**See** ${token("a", name)}, ok` });
      expect(c.dom.querySelector(".db-mention")!.textContent).toBe(name);
      expect(c.dom.querySelector("img,a,em,code")).toBeNull();
      expect(splitFileNames(c.markdown())).toEqual(["**See** ", { id: uuid("a"), name }, ", ok"]);
    },
  );

  it("keeps text of the User that looks like a File Name", async () => {
    const c = await setup([file("a")], { defaultValue: "Use [[file:abc:notes]] now" });
    expect(c.text()).toBe("Use [[file:abc:notes]] now");
    expect(splitFileNames("Use [[file:abc:notes]] now")).toEqual(["Use [[file:abc:notes]] now"]);
  });

  it("adds files of the device also after a tile went away during its drag", async () => {
    const onAttach = vi.fn();
    const c = await setup([file("a")], { onAttach });
    const tile = document.querySelector('[data-slot="attachment-tile"]')!;
    fireEvent.dragStart(tile, { dataTransfer: { setData: vi.fn(), effectAllowed: "" } });
    c.show([]);
    c.editor.view.posAtCoords = () => ({ pos: 1, inside: 0, affinity: 1 });
    const dropped = new File(["x"], "x.txt");
    const dataTransfer = { files: [dropped], types: ["Files"], getData: () => "" };
    act(() => void fireEvent(c.dom, createEvent.drop(c.dom, { dataTransfer })));
    expect(onAttach).toHaveBeenCalledExactlyOnceWith([dropped]);
  });

  it("a code block has no `@` list", async () => {
    const c = await setup([file("a")]);
    act(() => void c.editor.commands.setCodeBlock());
    c.type("@");
    expect(screen.queryByRole("option")).toBeNull();
  });

  it("with `attachOff`, `+` is off and a pasted file still goes to the app", async () => {
    const onAttach = vi.fn();
    const c = await setup([], { onAttach, attachOff: true });
    expect((screen.getByRole("button", { name: "Add files" }) as HTMLButtonElement).disabled).toBe(true);
    const pasted = new File(["x"], "x.txt");
    fireEvent.paste(c.dom, { clipboardData: { files: [pasted], getData: () => "", types: ["Files"] } });
    expect(onAttach).toHaveBeenCalledExactlyOnceWith([pasted]);
  });
});

it("keeps the App logo inside the mention and submits the same text", async () => {
  const c = await setup([{ id: "googlecalendar", label: "Google Calendar", group: "Apps", logo: "google-calendar" }]);
  c.type("Ask @");
  await screen.findByRole("option");
  act(() => void fireEvent.keyDown(c.dom, { key: "Enter" }));
  expect(c.dom.querySelector(".db-mention [data-app-logo]")?.getAttribute("data-app-logo")).toBe("google-calendar");
  expect(c.markdown().trim()).toBe("Ask @Google Calendar");
  const copied = c.editor.getHTML();
  act(() => void c.editor.commands.setContent(copied));
  expect(c.dom.querySelectorAll(".db-mention [data-app-logo]")).toHaveLength(1);
  act(() => void fireEvent.keyDown(c.dom, { key: "Enter" }));
  expect(c.onSubmit).toHaveBeenCalledWith({
    markdown: "Ask @Google Calendar",
    mentions: [{ trigger: "@", id: "googlecalendar", label: "Google Calendar" }],
  });
});

it("decorates an App in a restored draft or Edit without changing Markdown", async () => {
  const c = await setup([], { defaultValue: "Ask @Gmail and `@Gmail`" });
  expect(c.dom.querySelectorAll("[data-app-logo]")).toHaveLength(1);
  expect(c.markdown()).toBe("Ask @Gmail and `@Gmail`");
});

it("removes an App as one node on Backspace and restores the logo on Undo", async () => {
  const c = await setup([{ id: "gmail", label: "Gmail", group: "Apps", logo: "gmail" }]);
  c.type("@gm");
  await screen.findByRole("option");
  act(() => void fireEvent.keyDown(c.dom, { key: "Enter" }));
  act(() => void c.editor.commands.setTextSelection(2));
  act(() => c.editor.view.dispatch(closeHistory(c.editor.state.tr)));
  act(() => void fireEvent.keyDown(c.dom, { key: "Backspace" }));
  expect(c.dom.querySelector(".db-mention")).toBeNull();
  act(() => void c.editor.commands.undo());
  expect(c.dom.querySelector('[data-app-logo="gmail"]')).toBeTruthy();
  expect(c.markdown().trim()).toBe("@Gmail");
});
