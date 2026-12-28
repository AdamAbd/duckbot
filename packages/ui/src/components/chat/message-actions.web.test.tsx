// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { ChatMessage } from "./chat-message.web";
import { MessageSelection } from "./message-actions.web";
import type { MessageAction, MessagePart } from "./message-actions.types";

// The real list has 1,900 emojis. jsdom is slow with them.
vi.mock("../../lib/emojis.gen", () => ({
  EMOJI_GROUPS: [
    ["Smileys", "😀 grinning face\n😺 smiling cat"],
    ["Activities", "🎉 party popper"],
  ],
}));

beforeAll(() => {
  // jsdom has no layout.
  Range.prototype.getBoundingClientRect = () => new DOMRect(50, 0, 80, 0);
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const REPLY = 'First paragraph.\n\nSecond **paragraph**.\n\n```ts title="a.ts"\nlet a = 1;\n```';

function setup(sender: "bot" | "user" = "bot", text = REPLY) {
  const calls: Record<string, (part?: MessagePart) => void> = {
    copy: vi.fn(),
    part: vi.fn(),
    edit: vi.fn(),
    retry: vi.fn(),
  };
  const actions: MessageAction[] = [
    { id: "copy", label: "Copy", places: ["bar", "touch", "selection"], shortcut: "c", onAction: calls.copy! },
    { id: "copy-part", label: "Copy this part", places: ["more"], onAction: calls.part! },
    { id: "select-text", label: "Select text", places: ["touch"] },
    { id: "edit", label: "Edit", places: ["more", "touch"], movesFocus: true, onAction: calls.edit! },
    { id: "retry", label: "Retry", places: ["more", "touch"], onAction: calls.retry! },
  ];
  render(
    <MessageSelection actions={actions}>
      <ChatMessage sender={sender} text={text} actions={actions} />
      <button>After</button>
    </MessageSelection>,
  );
  const message = screen.getByRole("group", { name: sender === "bot" ? "Reply" : "Your message" });
  return { calls, message, user: userEvent.setup() };
}
// `user-event` moves the pointer without `relatedTarget`, so React sees it leave the message. Browsers send it.
const openMore = () => fireEvent.click(screen.getByRole("button", { name: "More actions" }));
const bar = () => screen.queryByRole("toolbar", { name: "Message actions" });

describe("the bar beside the bubble", () => {
  it.each([
    ["bot", "right"],
    ["user", "left"],
  ] as const)("shows on hover for %s, outside the flow", async (sender, side) => {
    const { message, user } = setup(sender);
    expect(bar()).toBeNull();
    await user.hover(message);
    expect(bar()?.parentElement?.className).toContain("absolute");
    expect(bar()?.parentElement?.dataset.side).toBe(side);
    await user.unhover(message);
    expect(bar()).toBeNull();
  });

  it("shows on keyboard focus, and Tab goes through its buttons", async () => {
    const { calls, message, user } = setup();
    await user.tab();
    expect(document.activeElement).toBe(message);
    expect(bar()).toBeTruthy();
    await user.keyboard("c");
    expect(calls.copy).toHaveBeenCalledTimes(1);
    expect(calls.copy).toHaveBeenCalledWith();
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Copy" }));
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "More actions" }));
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "After" }));
    expect(bar()).toBeNull();
  });

  it("stays when the window loses the focus", async () => {
    const { user } = setup();
    await user.tab();
    await user.tab();
    fireEvent.blur(document.activeElement!, { relatedTarget: null });
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Copy" }));
  });

  it("does not copy with ⌘C or Ctrl+C", async () => {
    const { calls, user } = setup();
    await user.tab();
    await user.keyboard("{Control>}c{/Control}{Meta>}c{/Meta}");
    expect(calls.copy).not.toHaveBeenCalled();
  });

  it("has no bar and no focus stop without actions", async () => {
    render(<ChatMessage sender="bot" text="Hi" actions={[]} />);
    const message = screen.getByRole("group", { name: "Reply" });
    await userEvent.setup().hover(message);
    expect(bar()).toBeNull();
    expect(message.hasAttribute("tabindex")).toBe(false);
  });
});

describe("the More menu", () => {
  it("gives the focus back to its button after Escape and after an action", async () => {
    const { calls, user } = setup();
    await user.tab();
    await user.tab();
    await user.tab();
    const more = () => screen.getByRole("button", { name: "More actions" });
    await user.keyboard("{Enter}");
    await screen.findByRole("menuitem", { name: "Retry" });
    await user.keyboard("{Escape}");
    await waitFor(() => expect(document.activeElement).toBe(more()));
    await user.keyboard("{Enter}");
    await user.click(await screen.findByRole("menuitem", { name: "Retry" }));
    expect(calls.retry).toHaveBeenCalledOnce();
    await waitFor(() => expect(document.activeElement).toBe(more()));
  });

  it("leaves the focus alone after an action that moves it", async () => {
    const { calls, user, message } = setup("user");
    await user.hover(message);
    openMore();
    await user.click(await screen.findByRole("menuitem", { name: "Edit" }));
    expect(calls.edit).toHaveBeenCalledOnce();
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    expect(bar()).toBeNull();
  });

  it("marks and copies the paragraph under the pointer", async () => {
    const { calls, user } = setup();
    await user.hover(screen.getByText("paragraph"));
    openMore();
    const item = await screen.findByRole("menuitem", { name: "Copy this part" });
    expect(document.querySelector("[data-marked]")?.textContent).toBe("Second paragraph.");
    await user.click(item);
    expect(calls.part).toHaveBeenCalledWith({
      text: "Second paragraph.",
      html: "<p>Second <strong>paragraph</strong>.</p>",
    });
    await waitFor(() => expect(document.querySelector("[data-marked]")).toBeNull());
  });

  it("selects a part with the arrow keys, and copies code without its label", async () => {
    const { calls, user } = setup();
    await user.tab();
    await user.keyboard("{ArrowUp}");
    expect(document.querySelector("[data-marked]")?.tagName).toBe("PRE");
    await user.tab();
    await user.tab();
    await user.keyboard("{Enter}");
    await user.click(await screen.findByRole("menuitem", { name: "Copy this part" }));
    expect(calls.part).toHaveBeenCalledWith({ text: "let a = 1;", html: "<pre><code>let a = 1;</code></pre>" });
  });
});

describe("the marked part", () => {
  it("is the list item under the pointer, also with a list inside it", async () => {
    const { calls, user } = setup("bot", "Intro.\n\n- Fruit\n  - Apple");
    await user.hover(screen.getByText("Fruit"));
    openMore();
    await user.click(await screen.findByRole("menuitem", { name: "Copy this part" }));
    expect(calls.part).toHaveBeenCalledWith(
      expect.objectContaining({ text: expect.stringMatching(/^Fruit\s*Apple$/) }),
    );
  });

  it("does not change when the pointer crosses a paragraph on its way to the bar", () => {
    vi.useFakeTimers();
    const { message } = setup();
    const mouse = { pointerType: "mouse" };
    fireEvent.pointerMove(message, mouse);
    fireEvent.pointerOver(screen.getByText("First paragraph."), mouse);
    fireEvent.pointerOver(screen.getByText("paragraph"), mouse);
    fireEvent.pointerEnter(bar()!.parentElement!, mouse);
    act(() => void vi.advanceTimersByTime(500));
    openMore();
    expect(document.querySelector("[data-marked]")?.textContent).toBe("First paragraph.");
  });

  it("leaves Shift and the arrows to the selection", async () => {
    const { user } = setup();
    await user.tab();
    await user.keyboard("{Shift>}{ArrowDown}{/Shift}");
    expect(document.querySelector("[data-marked]")).toBeNull();
  });
});

describe("press and hold", () => {
  const touch = { pointerType: "touch", clientX: 10, clientY: 10 };

  it("lifts the message with its menu, and Select text copies the selected words", () => {
    vi.useFakeTimers();
    const { calls, message } = setup();
    fireEvent.pointerDown(message, touch);
    expect(screen.queryByRole("dialog")).toBeNull();
    act(() => void vi.advanceTimersByTime(500));
    expect(screen.getByRole("dialog", { name: "Message actions" })).toBeTruthy();
    expect(document.querySelector<HTMLElement>('[data-slot="lifted-message"]')?.style.maxHeight).toBe("300px");
    expect(screen.queryByRole("button", { name: "Copy this part" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Select text" }));
    const words = document.querySelector('[data-slot="lifted-message"] p')!;
    act(() => {
      document.getSelection()!.selectAllChildren(words);
      document.dispatchEvent(new Event("selectionchange"));
    });
    fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    expect(calls.copy).toHaveBeenCalledWith(expect.objectContaining({ text: "First paragraph." }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("does nothing when the finger scrolls", () => {
    vi.useFakeTimers();
    const { message } = setup();
    fireEvent.pointerDown(message, touch);
    fireEvent.pointerMove(message, { ...touch, clientY: 60 });
    act(() => void vi.advanceTimersByTime(500));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("selected text", () => {
  const select = (element: Element) =>
    act(() => {
      document.getSelection()!.selectAllChildren(element);
      document.dispatchEvent(new Event("selectionchange"));
    });

  it("shows a bar that copies the words, and goes away with the selection", () => {
    const { calls } = setup();
    select(screen.getByText("First paragraph."));
    const selected = screen.getByRole("toolbar", { name: "Selected text" });
    expect(selected.textContent).toBe("Copy");
    fireEvent.click(selected.querySelector("button")!);
    expect(calls.copy).toHaveBeenCalledWith({ text: "First paragraph.", html: "First paragraph." });
    expect(screen.queryByRole("toolbar", { name: "Selected text" })).toBeNull();
  });

  it("has the actions of the message only when all words are in one message", () => {
    const reply = vi.fn();
    const copy: MessageAction = { id: "copy", label: "Copy", places: ["selection"] };
    const actions: MessageAction[] = [
      { id: "reply", label: "Reply", places: ["bar", "selection"], onAction: reply },
      copy,
    ];
    render(
      <MessageSelection actions={[copy]}>
        <ChatMessage sender="bot" text="Friday at 14:00" actions={actions} />
        <ChatMessage sender="user" text="Thanks" actions={actions} />
      </MessageSelection>,
    );
    const names = () =>
      [...(screen.queryByRole("toolbar", { name: "Selected text" })?.children ?? [])].map((b) => b.textContent);
    const first = screen.getByText("Friday at 14:00").firstChild!;
    const second = screen.getByText("Thanks").firstChild!;
    const pick = (end: Node, offset: number) =>
      act(() => {
        document.getSelection()!.setBaseAndExtent(first, 0, end, offset);
        fireEvent(document, new Event("selectionchange"));
      });
    pick(second, 3);
    expect(names()).toEqual(["Copy"]);
    // Three clicks: the selection ends at the start of the next message.
    pick(second, 0);
    expect(names()).toEqual(["Reply", "Copy"]);
    pick(first, 6);
    fireEvent.click(screen.getByRole("button", { name: "Reply" }));
    expect(reply).toHaveBeenCalledWith(expect.objectContaining({ text: "Friday" }));
  });

  it("ignores text outside the bubbles", () => {
    setup();
    select(screen.getByText("After"));
    expect(screen.queryByRole("toolbar", { name: "Selected text" })).toBeNull();
  });
});

describe("React", () => {
  function reactSetup(selected: string | null = null, sender: "bot" | "user" = "bot") {
    const onPick = vi.fn();
    const actions: MessageAction[] = [
      {
        id: "react",
        label: "React",
        places: ["bar"],
        shortcut: "e",
        picker: { quick: ["👍", "👎", "🎉"], recent: ["🦆"], selected, onPick },
      },
      { id: "copy", label: "Copy", places: ["bar", "touch"], shortcut: "c", onAction: vi.fn() },
    ];
    const reactions = [
      { emoji: "👀", label: "Chief reacted 👀", mine: false },
      ...(selected ? [{ emoji: selected, label: `You reacted ${selected}`, mine: true, waiting: true }] : []),
    ];
    render(<ChatMessage sender={sender} text="Hello" actions={actions} reactions={reactions} />);
    return {
      onPick,
      message: screen.getByRole("group", { name: sender === "bot" ? "Reply" : "Your message" }),
      user: userEvent.setup(),
    };
  }

  it("opens the quick emojis with E, picks with the keyboard, and goes back to the message", async () => {
    const { onPick, message, user } = reactSetup();
    await user.tab();
    await user.keyboard("e");
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "React 👍" })));
    await user.keyboard("{ArrowRight}{ArrowRight}");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "React 🎉" }));
    // `All emojis` is no Tab stop, so only the arrow keys reach it.
    await user.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "All emojis" }));
    await user.keyboard("{ArrowLeft}{Enter}");
    expect(onPick).toHaveBeenCalledExactlyOnceWith("🎉");
    await waitFor(() => expect(document.activeElement).toBe(message));
    expect(screen.queryByRole("toolbar", { name: "Quick reactions" })).toBeNull();
  });

  it("closes with a second press on the button after E opened it", async () => {
    const { user } = reactSetup();
    await user.tab();
    await user.keyboard("e");
    await screen.findByRole("toolbar", { name: "Quick reactions" });
    fireEvent.click(screen.getByRole("button", { name: "React", hidden: true }));
    await waitFor(() => expect(screen.queryByRole("toolbar", { name: "Quick reactions" })).toBeNull());
  });

  it("has all emojis with a search, groups and arrow keys", async () => {
    const { onPick, message, user } = reactSetup();
    fireEvent.pointerMove(message);
    fireEvent.click(screen.getByRole("button", { name: "React" }));
    fireEvent.click(await screen.findByRole("button", { name: "All emojis" }));
    const search = await screen.findByRole("textbox", { name: "Search emojis" });
    await screen.findByRole("region", { name: "Smileys" });
    expect(screen.getAllByRole("region").map((r) => r.getAttribute("aria-label"))).toEqual([
      "Recent",
      "Smileys",
      "Activities",
    ]);
    fireEvent.change(search, { target: { value: "smile cat" } });
    expect(screen.getAllByRole("region")).toHaveLength(1);
    act(() => search.focus());
    await user.keyboard("{ArrowDown}");
    expect(document.activeElement?.getAttribute("aria-label")).toMatch(/cat/);
    await user.keyboard("{ArrowUp}");
    expect(document.activeElement).toBe(search);
    fireEvent.change(search, { target: { value: "qqq" } });
    expect(screen.getByRole("status").textContent).toBe("No emojis found");
    fireEvent.change(search, { target: { value: "party popper" } });
    await user.keyboard("{Enter}");
    expect(onPick).toHaveBeenCalledExactlyOnceWith("🎉");
  });

  it("shows the reactions, and a press on the own one removes it", () => {
    const { onPick } = reactSetup("🎉", "user");
    expect(screen.getByRole("img", { name: "Chief reacted 👀" }).className).not.toContain("opacity-50");
    const own = screen.getByRole("button", { name: "You reacted 🎉. Remove" });
    expect(own.className).toContain("opacity-50");
    fireEvent.click(own);
    expect(onPick).toHaveBeenCalledExactlyOnceWith("🎉");
  });

  it("stacks the same emojis with a count, and gives the stack of the User a dark border", () => {
    const reactions = [
      { emoji: "👍", label: "You and Chief reacted 👍", mine: true, count: 2 },
      { emoji: "👀", label: "Scout reacted 👀", mine: false, count: 1 },
      { emoji: "🎉", label: "Coder reacted 🎉", mine: false, count: 1 },
    ];
    render(<ChatMessage sender="bot" text="Hello" actions={[]} reactions={reactions} />);
    const mine = screen.getByRole("img", { name: "You and Chief reacted 👍" });
    expect(mine.textContent).toBe("👍2");
    expect(mine.className).toContain("border-foreground");
    const other = screen.getByRole("img", { name: "Scout reacted 👀" });
    expect(other.textContent).toBe("👀");
    expect(other.className).not.toContain("border-foreground");
  });

  it("shows the quick emojis above the lifted message, and opens the full list in a drawer", async () => {
    vi.useFakeTimers();
    window.matchMedia ??= (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as never;
    const { onPick, message } = reactSetup("👎");
    const hold = () => {
      fireEvent.pointerDown(message, { pointerType: "touch" });
      act(() => void vi.advanceTimersByTime(500));
      fireEvent.pointerUp(message, { pointerType: "touch" });
    };
    hold();
    expect(screen.getByRole("button", { name: "React 👎" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "React 👍" }));
    expect(onPick).toHaveBeenCalledExactlyOnceWith("👍");
    expect(screen.queryByRole("button", { name: "React 👍" })).toBeNull();
    hold();
    fireEvent.click(screen.getByRole("button", { name: "All emojis" }));
    vi.useRealTimers();
    const drawer = await screen.findByRole("dialog", { name: "All emojis" });
    expect(drawer.contains(await screen.findByRole("textbox", { name: "Search emojis" }))).toBe(true);
  });
});
