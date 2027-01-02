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

const { ChatMessage, ChatTurn } = await import("./chat-message.native");
const { Toaster, toast } = await import("../ui/sonner.native");
const { AttachmentTile } = await import("./attachment-tile.native");
const { ChatPicture } = await import("./chat-picture.native");
const { FilePreview } = await import("./file-preview.native");
const { WorkedTrace } = await import("./worked-trace.native");
const { MessageList } = await import("./message-list.native");
const { CallPanel } = await import("./call-panel.native");
const { ChoiceListCard } = await import("./chat-cards.native");
const { ApprovalCard } = await import("../trust/approval.native");
const { DeskCard } = await import("../desk/desk-card.native");

const { MessageActions } = await import("./message-actions.native");
const { Quote } = await import("./quote.native");
const { PanResponder } = await import("../../test/rn-mock.native");

afterEach(cleanup);

it("native: a short chat starts directly above the Composer", () => {
  const items = ["one", "two"].map((id) => ({ id, node: id }));
  const { rerender } = render(<MessageList items={items} label="Chat" />);
  const top = () => ["one", "two"].map((id) => screen.getByText(id).closest(".mt-auto") !== null);
  expect(top()).toEqual([true, false]);
  rerender(<MessageList items={items} label="Thread" startAt="start" />);
  expect(top()).toEqual([false, false]);
});

describe("native Reply and Quote", () => {
  type Swipe = Record<string, (event: null, move: { dx: number; dy: number }) => unknown>;
  const swipeOf = (actions: Parameters<typeof MessageActions>[0]["actions"]) => {
    const create = vi.spyOn(PanResponder, "create");
    render(
      <MessageActions sender="bot" actions={actions}>
        Hi
      </MessageActions>,
    );
    const [config] = create.mock.calls[0] as unknown as [Swipe];
    create.mockRestore();
    return config;
  };

  it("replies after a long swipe right, and not after a short swipe or a scroll", () => {
    const onAction = vi.fn();
    const swipe = swipeOf([{ id: "reply", label: "Reply", places: ["bar", "touch", "selection"], onAction }]);
    expect(swipe.onMoveShouldSetPanResponder!(null, { dx: 20, dy: 4 })).toBe(true);
    expect(swipe.onMoveShouldSetPanResponder!(null, { dx: 20, dy: 40 })).toBe(false);
    expect(swipe.onMoveShouldSetPanResponder!(null, { dx: -40, dy: 0 })).toBe(false);
    swipe.onPanResponderRelease!(null, { dx: 30, dy: 0 });
    expect(onAction).not.toHaveBeenCalled();
    swipe.onPanResponderRelease!(null, { dx: 70, dy: 0 });
    expect(onAction).toHaveBeenCalledExactlyOnceWith();
  });

  it("does not move a message that has no Reply", () => {
    expect(swipeOf([]).onMoveShouldSetPanResponder!(null, { dx: 60, dy: 0 })).toBe(false);
  });

  it("is a button only when the original message is in the thread", () => {
    const onSelect = vi.fn();
    const view = render(<Quote text="Sam is free" onSelect={onSelect} />);
    fireEvent.click(screen.getByRole("button", { name: "Reply to Sam is free" }));
    expect(onSelect).toHaveBeenCalledOnce();
    view.rerender(<Quote text="Sam is free" />);
    // The mock shows each Pressable as a button.
    expect(screen.getByRole<HTMLButtonElement>("button").disabled).toBe(true);
    expect(screen.getByText("Sam is free")).toBeTruthy();
  });
});

it("names the author of a Quote", () => {
  render(<Quote text="Sam is free" authorName="Research Bot" />);
  expect(screen.getByText("Research Bot: Sam is free")).toBeTruthy();
});

describe("native Toast", () => {
  it("keeps the 56 dp Top Bar clear and leaves Settings Toasts at the bottom", () => {
    const view = render(<Toaster />);
    act(() => void toast("Launch.txt removed"));
    const host = view.container.firstElementChild as HTMLElement;
    expect(parseFloat(host.style.paddingTop)).toBeGreaterThanOrEqual(56);
    view.rerender(<Toaster position="bottom-right" />);
    expect(host.style.paddingTop).toBe("");
    expect(host.style.paddingBottom).toBe("8px");
    act(() => toast.dismiss());
  });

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

it("copies and downloads a picture from the native preview", () => {
  const onCopy = vi.fn();
  const onDownload = vi.fn();
  render(
    <FilePreview
      open
      onOpenChange={() => {}}
      name="photo.png"
      meta="PNG · 4 KB"
      picture={{ width: 4, height: 3 }}
      content={{ kind: "image", src: "data:image/png;base64,AQI=" }}
      onCopy={onCopy}
      onDownload={onDownload}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Copy photo.png" }));
  fireEvent.click(screen.getByRole("button", { name: "Download photo.png" }));
  expect([onCopy.mock.calls.length, onDownload.mock.calls.length]).toEqual([1, 1]);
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

  it("exposes a link inside a Bot message and opens its destination", async () => {
    const { Linking } = await import("react-native");
    const open = vi.spyOn(Linking, "openURL");
    render(<ChatMessage sender="bot" text="See [Notes](https://example.test/notes)" actions={[]} />);
    fireEvent.click(screen.getByRole("link", { name: "Notes" }));
    expect(open).toHaveBeenCalledWith("https://example.test/notes");
    open.mockRestore();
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
  expect(screen.getByLabelText("Morning brief").textContent).toContain("Every day at 07:00");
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

it("native ChatPicture shows its work, then the picture with its actions (#220)", () => {
  const onAgain = vi.fn();
  const onShow = vi.fn();
  const frame = { name: "Picture", width: 300, height: 200, onShow };
  const { container, rerender } = render(
    <ChatPicture {...frame} doing="Making the image…" note="OpenAI gets your description." />,
  );
  expect(screen.getByText("Making the image…")).toBeTruthy();
  expect(container.firstElementChild?.className).toContain("w-[280px]");
  const imageBox = () => container.querySelector<HTMLElement>(".overflow-hidden")!.style;
  expect(imageBox().width).toBe("280px");
  expect(onShow).toHaveBeenCalledOnce();
  rerender(<ChatPicture {...frame} src="data:image/png;base64,AA==" onAgain={onAgain} />);
  expect(screen.getByLabelText("Picture")).toBeTruthy();
  fireEvent.click(screen.getByLabelText("Make again: Picture"));
  expect(onAgain).toHaveBeenCalledOnce();
  rerender(<ChatPicture {...frame} small doing="Making the image…" />);
  expect(container.firstElementChild?.className).toContain("w-[175px]");
  expect(imageBox().width).toBe("175px");
});

describe("native WorkedTrace", () => {
  const steps = [
    { id: "a", label: "Checked Gmail", status: "done" as const },
    { id: "b", label: "Couldn't reach Notion", status: "error" as const },
  ];

  it("separates the Worked Trace from the result and groups adjacent bubbles", () => {
    const result = <ChatMessage sender="bot" text="Done" />;
    const { container, rerender } = render(
      <ChatTurn>
        <WorkedTrace state="done" steps={steps} elapsedMs={30_000} />
        {result}
      </ChatTurn>,
    );
    expect(container.firstElementChild?.classList.contains("gap-3")).toBe(true);
    rerender(
      <ChatTurn>
        {result}
        {result}
      </ChatTurn>,
    );
    expect(container.firstElementChild?.classList.contains("gap-1")).toBe(true);
  });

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

it("keeps the handoff destination and time together when the progress wraps", () => {
  render(
    <WorkedTrace
      state="working"
      actor={{ kind: "bot", character: "research-bot", name: "Chief of Staff → Research Bot" }}
      steps={[{ id: "prices", label: "Compare prices", status: "running" }]}
      elapsedMs={64000}
    />,
  );
  expect(screen.getByText(/Chief of Staff → Research Bot · Compare prices · 1m 4s/)).toBeTruthy();
});

it("uses the small Bot name and a separate time above a tinted message", () => {
  render(
    <ChatMessage
      sender="bot"
      text="Two plans"
      tint="blue"
      header={{ name: "Research Bot", character: "research-bot", meta: "09:12" }}
    />,
  );
  expect(screen.getByText("Research Bot").classList.contains("text-xs")).toBe(true);
  expect(screen.getByText("· 09:12")).toBeTruthy();
});

it("lets the round, replies and reactions grow at large text sizes", async () => {
  const { GroupBar, RepliesDivider, ReplySummary } = await import("./chat-notices.native");
  render(
    <>
      <GroupBar characters={["research-bot"]} members="You and Research Bot" round="Round 1 of 6" />
      <RepliesDivider label="2 replies" />
      <ReplySummary characters={[]} replies="3 replies" lastReply="Last reply 10:00" />
      <ChatMessage
        sender="bot"
        text="Plans"
        actions={[]}
        reactions={[{ emoji: "👍", label: "Two votes", mine: true, count: 2 }]}
      />
    </>,
  );
  expect(screen.getByText("Round 1 of 6").parentElement?.className).toContain("min-h-5");
  expect(screen.getByText("2 replies").parentElement?.className).toContain("min-h-5");
  expect(screen.getByText("3 replies").closest("button")?.className).toContain("min-h-5");
  expect(screen.getByLabelText("Two votes").className).toContain("min-h-5.75");
});

it("frames the request and puts the status beside the title before the input values", () => {
  const { container } = render(
    <ApprovalCard
      title="Send reply"
      description="From Gmail"
      status="pending"
      details={[{ label: "Subject", value: "Launch" }]}
    />,
  );
  const frame = container.querySelector(".bg-subtle");
  expect(frame?.textContent).toContain("Send replyNeeds your Approval");
  expect(frame?.querySelector(".bg-raised")?.textContent).toBe("Subject: Launch");
});

it("shows a logo for an old App mention outside code and links", () => {
  const { container } = render(
    <ChatMessage sender="user" text="Ask @Gmail and `@Gmail` [@Gmail](https://example.org)" />,
  );
  expect(container.querySelectorAll('[data-svg="xml"]')).toHaveLength(1);
  expect(container.textContent).toContain("Ask @Gmail");
});

it("native: the voice label and clock share the line above progress in the player", async () => {
  const { SpeechPlayer } = await import("./speech-player.native");
  render(
    <SpeechPlayer
      state="paused"
      position={() => ({ at: 8, length: 21 })}
      speed={1}
      onToggle={vi.fn()}
      onSpeed={vi.fn()}
      onClose={vi.fn()}
    />,
  );
  const line = screen.getByText("AI voice").parentElement!;
  expect(line).toContain(screen.getByText("0:08 / 0:21"));
  expect(line.contains(screen.getByRole("progressbar"))).toBe(false);
});

it.each(["user", "bot"] as const)("shows the %s App logo and name without a broken chip", (sender) => {
  const { container } = render(<ChatMessage sender={sender} text="Ask @Gmail" />);
  const logo = container.querySelector('[data-svg="xml"]')!;
  expect(logo.closest('[class*="w-[18px]"]')?.className).not.toContain("foreground/");
  expect(screen.getByText("@Gmail").className).toContain("font-medium");
  expect(screen.getByText("@Gmail").className).not.toMatch(/\bbg-/);
});

it("keeps the exact Approval on Android Back and requires a separate tap in the small view", () => {
  const approve = vi.fn();
  const mute = vi.fn();
  const end = vi.fn();
  render(
    <CallPanel
      character="chief-of-staff"
      name="Chief"
      seconds={134}
      level={0}
      state="Needs your Approval"
      thinking={false}
      waiting
      again={false}
      muted={false}
      toggleMute={mute}
      captions={false}
      caption="Yes"
      toggleCaptions={vi.fn()}
      end={end}
      approval={<button onClick={approve}>Approve send</button>}
    />,
  );
  expect(screen.getByText("Tap Approve or Deny")).toBeTruthy();
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByText("Needs your Approval · 2:14")).toBeTruthy();
  fireEvent.click(screen.getByLabelText("Mute"));
  expect(mute).toHaveBeenCalledOnce();
  expect(approve).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Approve send"));
  expect(approve).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByLabelText("Expand call, Needs your Approval"));
  fireEvent.click(screen.getByLabelText("End call"));
  expect(end).toHaveBeenCalledOnce();
});

it("does not duplicate the Approval that is visible in the conversation", () => {
  render(
    <CallPanel
      character="chief-of-staff"
      name="Chief"
      seconds={0}
      level={0}
      state="Needs your Approval"
      thinking={false}
      waiting
      again={false}
      muted={false}
      toggleMute={vi.fn()}
      captions={false}
      caption=""
      toggleCaptions={vi.fn()}
      end={vi.fn()}
      approvalInView
      approval={<button>Approve send</button>}
    />,
  );
  expect(screen.getByText("Approve send")).toBeTruthy();
  fireEvent.click(screen.getByLabelText("Make call small"));
  expect(screen.queryByText("Approve send")).toBeNull();
  expect(screen.getByText("Needs your Approval · 0:00")).toBeTruthy();
});
