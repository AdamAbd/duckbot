// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

vi.mock("react-native", () => import("../../test/rn-mock.native"));
vi.mock("uniwind", () => import("../../test/native-mocks").then((m) => m.uniwind));
vi.mock("lucide-react-native", () => import("../../test/native-mocks").then((m) => m.lucide));
vi.mock("react-native-svg", () => import("../../test/native-mocks").then((m) => m.svg));
vi.mock("react-native-safe-area-context", () => import("../../test/native-mocks").then((m) => m.safeArea));
// The ES modules of these two do not load in Node. The rows of a Choice List handle the tap.
vi.mock("@rn-primitives/checkbox", () => ({}));
vi.mock("@rn-primitives/radio-group", async () => {
  const { View } = await import("../../test/rn-mock.native");
  return { Root: View, Item: View, Indicator: () => null };
});
vi.mock("expo-clipboard", () => import("../../test/native-mocks").then((m) => m.clipboard));

// The real list has 1,900 emojis. jsdom is slow with them.
vi.mock("../../lib/emojis.gen", () => ({
  EMOJI_GROUPS: [
    ["Smileys", "😀 grinning face\n😺 smiling cat"],
    ["Activities", "🎉 party popper"],
  ],
}));

const { ChatMessage } = await import("./chat-message.native");
const { Toaster, toast } = await import("../ui/sonner.native");
const { AttachmentTile } = await import("./attachment-tile.native");
const { WorkedTrace } = await import("./worked-trace.native");
const { ChoiceListCard } = await import("./chat-cards.native");
const { ApprovalCard } = await import("../trust/approval.native");
const { DeskCard } = await import("../desk/desk-card.native");

afterEach(cleanup);

describe("native Toast", () => {
  it("runs its action one time and closes", () => {
    const onClick = vi.fn();
    render(<Toaster />);
    act(() => void toast("a.pdf removed", { action: { label: "Undo", onClick } }));
    fireEvent.click(screen.getByText("Undo"));
    expect(onClick).toHaveBeenCalledOnce();
    expect(screen.queryByText("a.pdf removed")).toBeNull();
  });

  it("tells how it closed", () => {
    vi.useFakeTimers();
    try {
      const onAutoClose = vi.fn();
      const onDismiss = vi.fn();
      render(<Toaster />);
      act(() => void toast("One", { onAutoClose, onDismiss }));
      act(() => void vi.advanceTimersByTime(4000));
      expect([onAutoClose.mock.calls.length, onDismiss.mock.calls.length]).toEqual([1, 0]);
      act(() => void toast("Two", { onAutoClose, onDismiss }));
      for (const more of ["Three", "Four", "Five"]) act(() => void toast(more));
      expect(onDismiss).toHaveBeenCalledOnce();
      act(() => toast.dismiss());
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("native ChatMessage", () => {
  it("shows a File Name as a label, never as Markdown, and opens its file", () => {
    const name = "*a* [x](https:b.example).pdf";
    const onOpenFile = vi.fn();
    const { container } = render(
      <ChatMessage
        sender="user"
        text={`Read ${name} now`}
        fileNames={[{ id: "a", name, at: [5] }]}
        onOpenFile={onOpenFile}
      />,
    );
    expect(container.textContent).toBe(`Read ${name} now`);
    expect(container.querySelector(".italic,.underline")).toBeNull();
    fireEvent.click(screen.getByText(name));
    expect(onOpenFile).toHaveBeenCalledExactlyOnceWith("a");
  });

  it("renders Bot Markdown with the same parser as web", () => {
    render(<ChatMessage sender="bot" text={"## Plan\n\nMove **Thursday**.\n\n- One\n- Two\n\n`pnpm test`"} />);
    expect(screen.getByRole("heading").textContent).toBe("Plan");
    expect(screen.getByText("Thursday").className).toContain("font-semibold");
    expect(screen.getByText("One")).toBeTruthy();
    expect(screen.getAllByText("•")).toHaveLength(2);
    expect(screen.getByText("pnpm test", { exact: false }).className).toContain("font-mono");
  });

  it("tints the Bot bubble with a Bot Tint", () => {
    const { container } = render(<ChatMessage sender="bot" text="Hi" tint="blue" />);
    expect(container.querySelector(".bg-tint-blue")).not.toBeNull();
    expect(container.querySelector(".bg-secondary")).toBeNull();
  });

  it("draws the User bubble dark and right-aligned, the Bot bubble grey", () => {
    const { container } = render(
      <>
        <ChatMessage sender="user" text="Hello" />
        <ChatMessage sender="bot" text="Hi" />
      </>,
    );
    const bubbles = container.querySelectorAll(".rounded-bubble");
    expect(bubbles).toHaveLength(2);
    expect(bubbles[0]!.className).toContain("bg-primary");
    expect(bubbles[1]!.className).toContain("bg-secondary");
    expect(container.querySelector(".flex-row-reverse")).toBeTruthy();
  });

  it("shows only the header when a Bot message has cards and no text", () => {
    const { container } = render(
      <ChatMessage sender="bot" text="" header={{ name: "Research Bot", character: "research-bot" }} />,
    );
    expect(screen.getByText("Research Bot")).toBeTruthy();
    expect(container.querySelector(".rounded-bubble")).toBeNull();
  });

  it("opens the menu after press and hold, and copies the selected words", () => {
    const onCopy = vi.fn();
    const onRetry = vi.fn();
    render(
      <ChatMessage
        sender="bot"
        text="Sam is free."
        actions={[
          { id: "copy", label: "Copy", places: ["bar", "touch", "selection"], onAction: onCopy },
          { id: "copy-part", label: "Copy this part", places: ["more"] },
          { id: "select-text", label: "Select text", places: ["touch"] },
          { id: "retry", label: "Retry", places: ["more", "touch"], onAction: onRetry },
        ]}
      />,
    );
    const hold = () => fireEvent.contextMenu(screen.getAllByText("Sam is free.")[0]!.closest("button")!);
    expect(screen.queryByText("Copy")).toBeNull();
    hold();
    expect(screen.queryByText("Copy this part")).toBeNull();
    fireEvent.click(screen.getByText("Retry"));
    expect(onRetry).toHaveBeenCalledOnce();
    expect(screen.queryByRole("dialog")).toBeNull();
    hold();
    fireEvent.click(screen.getByText("Select text"));
    const field = screen.getByLabelText<HTMLTextAreaElement>("Select text");
    field.setSelectionRange(0, 3);
    fireEvent.select(field);
    expect(screen.queryByText("Retry")).toBeNull();
    fireEvent.click(screen.getByText("Copy"));
    expect(onCopy).toHaveBeenCalledWith({ text: "Sam" });
  });
});

it("native message shows its reactions, the quick emojis, and all emojis", async () => {
  const onPick = vi.fn();
  render(
    <ChatMessage
      sender="bot"
      text="Sam is free."
      reactions={[{ emoji: "👀", label: "You reacted 👀", mine: true }]}
      actions={[
        {
          id: "react",
          label: "React",
          places: ["bar"],
          picker: { quick: ["👍", "👀"], recent: [], selected: "👀", onPick },
        },
      ]}
    />,
  );
  fireEvent.click(screen.getByLabelText("You reacted 👀. Remove"));
  expect(onPick).toHaveBeenLastCalledWith("👀");
  const hold = () => fireEvent.contextMenu(screen.getAllByText("Sam is free.")[0]!.closest("button")!);
  hold();
  fireEvent.click(screen.getByLabelText("React 👍"));
  expect(onPick).toHaveBeenLastCalledWith("👍");
  hold();
  fireEvent.click(screen.getByLabelText("All emojis"));
  fireEvent.click(await screen.findByLabelText("grinning face"));
  expect(onPick).toHaveBeenLastCalledWith("😀");
});

it("native ChoiceListCard shows its values, and stops while the server works", () => {
  const onValueChange = vi.fn();
  const card = (busyLabel?: string) => (
    <ChoiceListCard
      title="Morning brief"
      choices={[{ id: "0", label: "Every day at 07:00" }]}
      value="0"
      onValueChange={onValueChange}
      primaryAction={{ label: "Create routine" }}
      {...(busyLabel ? { busyLabel } : {})}
    >
      Next Run
    </ChoiceListCard>
  );
  const { rerender } = render(card());
  expect(document.body.textContent).toContain("Next Run");
  fireEvent.click(screen.getByText("Every day at 07:00"));
  expect(onValueChange).toHaveBeenCalledTimes(1);
  rerender(card("Creating…"));
  expect(screen.getByText("Creating…")).toBeTruthy();
  expect(screen.queryByText("Create routine")).toBeNull();
  fireEvent.click(screen.getByText("Every day at 07:00"));
  expect(onValueChange).toHaveBeenCalledTimes(1);
});

describe("native AttachmentTile", () => {
  it("shows the state of a sent file instead of its size", () => {
    const file = { id: "a", kind: "file" as const, name: "plan.txt", meta: "4 KB" };
    const { rerender } = render(<AttachmentTile attachment={{ ...file, state: "missing" }} />);
    expect(screen.getByText("Not available")).toBeTruthy();
    rerender(<AttachmentTile attachment={{ ...file, state: "partial" }} />);
    expect(screen.getByText("Read in part")).toBeTruthy();
    expect(screen.queryByText("4 KB")).toBeNull();
  });

  it("shows the percentage, then opens the file, or uploads it again after a failure", () => {
    const file = { id: "a", kind: "file" as const, name: "plan.txt", meta: "4 KB" };
    const onOpen = vi.fn();
    const onRetry = vi.fn();
    const tile = (state: "uploading" | "error" | "waiting") => (
      <AttachmentTile attachment={{ ...file, state, progress: 62 }} onOpen={onOpen} onRetry={onRetry} />
    );
    const { rerender } = render(tile("uploading"));
    expect(screen.getByText("62%")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Open plan.txt"));
    expect(onOpen).toHaveBeenCalledOnce();
    rerender(tile("waiting"));
    expect(screen.getByText("Waiting")).toBeTruthy();
    rerender(tile("error"));
    fireEvent.click(screen.getByLabelText("Try to upload plan.txt again"));
    expect(onRetry).toHaveBeenCalledOnce();
  });
});

describe("native WorkedTrace", () => {
  const steps = [
    { id: "a", label: "Checked Gmail", status: "done" as const },
    { id: "b", label: "Couldn't reach Notion", status: "error" as const },
  ];

  it("keeps failed steps visible while folded and opens on tap", () => {
    render(<WorkedTrace state="done" steps={steps} elapsedMs={30_000} />);
    expect(screen.queryByText("Checked Gmail")).toBeNull();
    expect(screen.getByText("Couldn't reach Notion").className).toContain("text-destructive");
    fireEvent.click(screen.getByRole("button", { expanded: false }));
    expect(screen.getByText("Checked Gmail")).toBeTruthy();
  });
});

describe("native trust and desk cards", () => {
  it("Approval Card: Approve then Deny, busy state hides both", () => {
    const onApprove = vi.fn();
    const { rerender } = render(
      <ApprovalCard title="Send reply" description="From Gmail" status="pending" onApprove={onApprove} />,
    );
    const buttons = screen.getAllByRole("button").map((b) => b.textContent);
    expect(buttons).toEqual(["Approve", "Deny"]);
    fireEvent.click(screen.getByText("Approve"));
    expect(onApprove).toHaveBeenCalledOnce();
    rerender(<ApprovalCard title="Send reply" description="From Gmail" status="approving" />);
    expect(screen.queryByText("Approve")).toBeNull();
    expect(screen.getByText("Approving…")).toBeTruthy();
  });

  it("Desk Card uses the default labels per kind", () => {
    render(
      <DeskCard
        kind="needs-you"
        bot="Code Bot"
        character="code-bot"
        source="Nightly"
        title="Didn't run"
        body="Offline"
      />,
    );
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Run now", "Skip"]);
  });
});
