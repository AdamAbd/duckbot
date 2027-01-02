// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { ComposerEditorProps } from "./composer-editor.dom";

vi.mock("react-native", () => import("../../test/rn-mock.native"));
vi.mock("uniwind", () => import("../../test/native-mocks").then((m) => m.uniwind));
vi.mock("lucide-react-native", () => import("../../test/native-mocks").then((m) => m.lucide));
vi.mock("react-native-svg", () => import("../../test/native-mocks").then((m) => m.svg));
vi.mock("react-native-safe-area-context", () => import("../../test/native-mocks").then((m) => m.safeArea));
vi.mock("expo-clipboard", () => import("../../test/native-mocks").then((m) => m.clipboard));

/** Stand-in for the Expo DOM editor: records props, starts only when `ready` is set. */
const editor = {
  ready: true,
  props: null as ComposerEditorProps | null,
  submit: vi.fn(),
  clear: vi.fn(),
  pick: vi.fn(),
  focus: vi.fn(),
};
vi.mock("./composer-editor.dom", () => ({
  default: function FakeEditor(props: ComposerEditorProps) {
    editor.props = props;
    React.useImperativeHandle(props.ref, () => ({
      submit: editor.submit,
      clear: editor.clear,
      pick: editor.pick,
      exitCodeBlock: vi.fn(),
      focus: editor.focus,
      blur: vi.fn(),
    }));
    React.useEffect(() => {
      if (editor.ready) void props.onReady();
    }, []);
    return <div data-testid="dom-editor" />;
  },
}));

const { Composer } = await import("./composer.native");

const mentionItems = [
  { id: "cos", label: "Chief of Staff", group: "Bots", character: "chief-of-staff" as const },
  { id: "gmail", label: "Gmail", group: "Apps", logo: "gmail" as const },
];

beforeEach(() => {
  editor.ready = true;
  editor.props = null;
  editor.submit.mockReset();
  editor.clear.mockReset();
  editor.pick.mockReset();
  editor.focus.mockReset();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("native Composer", () => {
  it("mounts the Tiptap DOM editor with the bridge props", () => {
    render(<Composer placeholder="Message Chief of Staff" mentionItems={mentionItems} />);
    expect(screen.getByTestId("dom-editor")).toBeTruthy();
    expect(editor.props?.placeholder).toBe("Message Chief of Staff");
    expect(editor.props?.hasMentions).toBe(true);
    expect(editor.props?.hasSkills).toBe(false);
    expect(editor.props?.dom?.style).toMatchObject({ height: 40 });
  });

  it("follows the 40–220 px height the editor reports", async () => {
    render(<Composer />);
    await act(() => editor.props!.onHeight(120));
    expect(editor.props?.dom?.style).toMatchObject({ height: 120 });
  });

  it("Send asks the editor to submit; the payload reaches onSubmit", async () => {
    const onSubmit = vi.fn();
    render(<Composer onSubmit={onSubmit} />);
    await act(() => editor.props!.onStatus({ empty: false, multiline: false, inCode: false }));
    fireEvent.click(screen.getByLabelText("Send"));
    expect(editor.submit).toHaveBeenCalledOnce();
    await act(() =>
      editor.props!.onSubmitPayload({
        markdown: "**hi** @Chief of Staff",
        mentions: [{ trigger: "@", id: "cos", label: "Chief of Staff" }],
        json: { type: "doc" },
      }),
    );
    expect(onSubmit).toHaveBeenCalledWith({
      markdown: "**hi** @Chief of Staff",
      mentions: [{ trigger: "@", id: "cos", label: "Chief of Staff" }],
    });
  });

  it("shows the floating @ picker natively and inserts the pick", async () => {
    render(<Composer mentionItems={mentionItems} />);
    await act(() => editor.props!.onSuggest({ trigger: "@", query: "gm" }));
    expect(screen.queryByText("Chief of Staff")).toBeNull();
    fireEvent.click(screen.getByText("Gmail"));
    expect(editor.pick).toHaveBeenCalledWith("gmail", "Gmail");
    await act(() => editor.props!.onSuggest(null));
    expect(screen.queryByText("Gmail")).toBeNull();
  });

  it("tells the editor which files the text can name", async () => {
    const files = [{ id: "f1", label: "plan.pdf", group: "Files in this message", file: "file" as const }];
    const view = render(<Composer mentionItems={[...files, ...mentionItems]} />);
    expect(editor.props?.fileIds).toEqual(["f1"]);
    await act(() => editor.props!.onSuggest({ trigger: "@", query: "" }));
    fireEvent.click(screen.getByText("plan.pdf"));
    expect(editor.pick).toHaveBeenCalledWith("f1", "plan.pdf");
    view.rerender(<Composer mentionItems={mentionItems} />);
    expect(editor.props?.fileIds).toEqual([]);
  });

  it("centers a single line with Add and Send below a Quote", () => {
    editor.ready = false;
    render(<Composer quote={{ text: "Sam is free" }} />);
    const row = screen.getByTestId("dom-editor").parentElement?.parentElement;
    expect(row?.classList.contains("items-center")).toBe(true);
    expect(screen.getByLabelText("Add files").classList.contains("size-7")).toBe(true);
    expect(screen.getByText("Message").classList.contains("left-0")).toBe(true);
  });

  it("keeps one enlarged line centered when the editor grows", async () => {
    render(<Composer />);
    await act(() => editor.props!.onHeight(50));
    const row = screen.getByTestId("dom-editor").parentElement?.parentElement;
    expect(row?.classList.contains("items-center")).toBe(true);
  });

  it("shows the Quote, opens the text for it, and removes it with its button or Esc", async () => {
    const onRemoveQuote = vi.fn();
    const view = render(<Composer onRemoveQuote={onRemoveQuote} />);
    expect(editor.focus).not.toHaveBeenCalled();
    view.rerender(<Composer quote={{ text: "Sam is free" }} onRemoveQuote={onRemoveQuote} />);
    expect(screen.getByText("Sam is free")).toBeTruthy();
    expect(editor.focus).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByLabelText("Remove quote"));
    expect(onRemoveQuote).toHaveBeenCalledOnce();
    await act(() => editor.props!.onEscape());
    expect(onRemoveQuote).toHaveBeenCalledTimes(2);
  });

  it("focuses a new Quote after the DOM editor becomes ready", async () => {
    editor.ready = false;
    const showKeyboard = vi.fn();
    const view = render(<Composer showKeyboard={showKeyboard} />);
    view.rerender(<Composer quote={{ text: "Reply" }} showKeyboard={showKeyboard} />);
    expect(showKeyboard).not.toHaveBeenCalled();
    editor.focus.mockClear();
    await act(() => editor.props!.onReady());
    expect(showKeyboard).toHaveBeenCalledOnce();
    expect(editor.focus).toHaveBeenCalledOnce();
  });

  it("focuses the fallback field and keeps the draft when a Quote arrives", () => {
    vi.useFakeTimers();
    editor.ready = false;
    const view = render(<Composer />);
    act(() => {
      vi.advanceTimersByTime(8_000);
    });
    const field = screen.getByLabelText<HTMLTextAreaElement>("Message");
    fireEvent.change(field, { target: { value: "Keep this draft" } });
    view.rerender(<Composer quote={{ text: "Sam is free" }} />);
    expect(field.classList.contains("px-0")).toBe(true);
    expect(document.activeElement).toBe(field);
    expect(field.value).toBe("Keep this draft");
  });

  it("shows the exit-code-block button only inside code", async () => {
    render(<Composer />);
    expect(screen.queryByLabelText("Exit code block")).toBeNull();
    await act(() => editor.props!.onStatus({ empty: false, multiline: false, inCode: true }));
    expect(screen.getByLabelText("Exit code block")).toBeTruthy();
  });

  it("falls back to a native TextInput when the editor is not ready in 8 s", () => {
    vi.useFakeTimers();
    editor.ready = false;
    const onSubmit = vi.fn();
    render(<Composer placeholder="Message" mentionItems={mentionItems} onSubmit={onSubmit} />);
    act(() => {
      vi.advanceTimersByTime(7_999);
    });
    expect(screen.getByTestId("dom-editor")).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.queryByTestId("dom-editor")).toBeNull();
    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "Ask @Chief of Staff" } });
    fireEvent.click(screen.getByLabelText("Send"));
    expect(onSubmit).toHaveBeenCalledWith({
      markdown: "Ask @Chief of Staff",
      mentions: [{ trigger: "@", id: "cos", label: "Chief of Staff" }],
    });
  });

  it("the @ picker sits in flow above the pill (Android cannot tap outside a parent's bounds)", async () => {
    render(<Composer mentionItems={mentionItems} />);
    await act(() => editor.props!.onSuggest({ trigger: "@", query: "" }));
    let node: HTMLElement | null = screen.getByText("Gmail");
    while (node) {
      expect(node.className ?? "").not.toMatch(/\b(absolute|bottom-full)\b/);
      node = node.parentElement;
    }
  });

  it("the native placeholder shows only until the page paints its own", async () => {
    editor.ready = false;
    render(<Composer placeholder="Message Chief of Staff" />);
    expect(screen.getByText("Message Chief of Staff")).toBeTruthy();
    await act(() => editor.props!.onHeight(40));
    expect(screen.queryByText("Message Chief of Staff")).toBeNull();
  });

  it("onReady counts once per mount even if the page loads again", async () => {
    vi.useFakeTimers();
    editor.ready = false;
    render(<Composer placeholder="Message" />);
    await act(() => editor.props!.onReady());
    await act(() => editor.props!.onReady());
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(screen.getByTestId("dom-editor")).toBeTruthy();
  });

  it("running: Stop replaces Send", () => {
    const onStop = vi.fn();
    render(<Composer state="running" onStop={onStop} />);
    expect(screen.queryByLabelText("Send")).toBeNull();
    fireEvent.click(screen.getByLabelText("Stop"));
    expect(onStop).toHaveBeenCalledOnce();
  });

  it("running with typed text: Send steers (Enter adds a new line on a phone keyboard)", async () => {
    const onStop = vi.fn();
    render(<Composer state="running" onStop={onStop} />);
    await act(() => editor.props!.onStatus({ empty: false, multiline: false, inCode: false }));
    expect(screen.queryByLabelText("Stop")).toBeNull();
    fireEvent.click(screen.getByLabelText("Send"));
    expect(editor.submit).toHaveBeenCalledOnce();
    await act(() => editor.props!.onStatus({ empty: true, multiline: false, inCode: false }));
    expect(screen.getByLabelText("Stop")).toBeTruthy();
  });

  it("waits for files: keeps the text, offers cancel, and empties when the message goes out", async () => {
    const onSubmit = vi.fn();
    const onCancelSend = vi.fn();
    const props = {
      onSubmit,
      onCancelSend,
      attachments: [{ id: "a", kind: "file" as const, name: "plan.pdf", state: "uploading" as const }],
      clearKey: 0,
    };
    const { rerender } = render(<Composer {...props} />);
    fireEvent.click(screen.getByLabelText("Send"));
    expect(editor.submit).toHaveBeenCalledOnce();
    expect(editor.props).toMatchObject({ uploadsReady: false, uploadFailed: false, locked: false });
    await act(() =>
      editor.props!.onSubmitPayload({ markdown: "Read", mentions: [], json: { type: "doc" }, kept: true }),
    );
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith({ markdown: "Read", mentions: [], kept: true });

    rerender(<Composer {...props} sending={{ progress: 62 }} />);
    expect(editor.props?.locked).toBe(true);
    expect(screen.getByLabelText("Uploading files")).toBeTruthy();
    // A double tap does not cancel.
    fireEvent.click(screen.getByLabelText("Cancel send"));
    expect(onCancelSend).not.toHaveBeenCalled();
    const now = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 1_000);
    fireEvent.click(screen.getByLabelText("Cancel send"));
    now.mockRestore();
    expect(onCancelSend).toHaveBeenCalledOnce();

    expect(editor.clear).not.toHaveBeenCalled();
    rerender(<Composer {...props} attachments={[]} clearKey={1} />);
    expect(editor.clear).toHaveBeenCalledOnce();
  });

  it("sends new text at once, and a double tap does not stop the Bot", async () => {
    const onStop = vi.fn();
    const now = vi.spyOn(Date, "now").mockReturnValue(10_000);
    try {
      const typed = () => editor.props!.onStatus({ empty: false, multiline: false, inCode: false });
      render(<Composer state="running" onStop={onStop} />);
      await act(typed);
      fireEvent.click(screen.getByLabelText("Send"));
      fireEvent.click(screen.getByLabelText("Send"));
      expect(editor.submit).toHaveBeenCalledTimes(2);
      await act(() => editor.props!.onStatus({ empty: true, multiline: false, inCode: false }));
      for (const at of [10_100, 10_300, 10_490]) {
        now.mockReturnValue(at);
        fireEvent.click(screen.getByLabelText("Stop"));
      }
      expect(onStop).not.toHaveBeenCalled();
      now.mockReturnValue(10_500);
      fireEvent.click(screen.getByLabelText("Stop"));
      expect(onStop).toHaveBeenCalledOnce();
    } finally {
      now.mockRestore();
    }
  });

  it("forwards onChange from both the DOM editor bridge and the TextInput fallback", async () => {
    const onChange = vi.fn();
    render(<Composer onChange={onChange} />);
    await act(() => editor.props!.onChange?.("draft text"));
    expect(onChange).toHaveBeenCalledWith("draft text");

    cleanup();
    vi.useFakeTimers();
    editor.ready = false;
    const onFallbackChange = vi.fn();
    render(<Composer placeholder="Message" onChange={onFallbackChange} />);
    act(() => {
      vi.advanceTimersByTime(8_000);
    });
    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "fallback draft" } });
    expect(onFallbackChange).toHaveBeenCalledWith("fallback draft");
  });
});

it("opens the drawer and the picker, blocks Send on failure and offers Retry or removal", () => {
  const pick = vi.fn(),
    retry = vi.fn(),
    remove = vi.fn();
  render(
    <Composer
      onAttachPress={pick}
      onRetryAttachment={retry}
      onRemoveAttachment={remove}
      attachments={[{ kind: "file", id: "a", name: "test.txt", state: "error" }]}
    />,
  );
  fireEvent.click(screen.getByLabelText("Add files"));
  expect(pick).not.toHaveBeenCalled();
  expect(screen.getByLabelText("Photos")).toBeTruthy();
  expect(screen.getByLabelText("Files")).toBeTruthy();
  fireEvent.click(screen.getByLabelText("Camera"));
  expect(pick).toHaveBeenCalledExactlyOnceWith("camera");
  expect(screen.queryByLabelText("Camera")).toBeNull();
  expect(screen.getByLabelText("Send").hasAttribute("disabled")).toBe(true);
  fireEvent.click(screen.getByLabelText("Try to upload test.txt again"));
  fireEvent.click(screen.getByLabelText("Remove test.txt"));
  expect(retry).toHaveBeenCalledWith("a");
  expect(remove).toHaveBeenCalledWith("a");
});

it("opens microphone settings and adds dictated text without sending", async () => {
  const settings = vi.fn(),
    submit = vi.fn(),
    added = vi.fn();
  const view = render(
    <Composer
      onSubmit={submit}
      dictation={{
        state: "line",
        icon: "microphone",
        text: "The microphone is off",
        action: { label: "Settings", onAction: settings },
        onCancel: vi.fn(),
      }}
    />,
  );
  fireEvent.click(screen.getByText("Settings"));
  expect(settings).toHaveBeenCalledOnce();
  view.rerender(<Composer onSubmit={submit} addText="Move the launch call to Thursday" onAdded={added} />);
  expect(editor.props?.transcript).toBe("Move the launch call to Thursday");
  expect(added).not.toHaveBeenCalled();
  await act(() => editor.props!.onAppended!());
  expect(added).toHaveBeenCalledOnce();
  expect(submit).not.toHaveBeenCalled();
});

it("confirms a recording without sending the draft", () => {
  const submit = vi.fn(),
    done = vi.fn();
  render(
    <Composer
      onSubmit={submit}
      dictation={{
        state: "recording",
        startedAt: Date.now() - 12000,
        level: () => 0.5,
        onDone: done,
        onCancel: vi.fn(),
      }}
    />,
  );
  expect(screen.getByText("0:12")).toBeTruthy();
  fireEvent.click(screen.getByLabelText("Write words"));
  expect(done).toHaveBeenCalledOnce();
  expect(submit).not.toHaveBeenCalled();
});

it("delivers the transcript with the unlocked editor props after writing", () => {
  const view = render(<Composer dictation={{ state: "writing", onCancel: vi.fn() }} />);
  expect(editor.props?.locked).toBe(true);
  view.rerender(<Composer addText="Move the meeting" />);
  expect(editor.props).toMatchObject({ locked: false, transcript: "Move the meeting" });
});

it("shows microphone startup before the recorder responds and ignores a second tap", () => {
  vi.useFakeTimers();
  const start = vi.fn();
  render(<Composer onMic={start} />);
  fireEvent.click(screen.getByLabelText("Dictate"));
  const waiting = screen.getByLabelText("Starting the microphone…");
  expect(screen.queryByLabelText("Write words")).toBeNull();
  expect(screen.queryByText("0:00")).toBeNull();
  fireEvent.click(waiting);
  expect(start).not.toHaveBeenCalled();
  act(() => {
    vi.advanceTimersByTime(100);
  });
  expect(start).toHaveBeenCalledOnce();
});

it("keeps space above and below a microphone warning that wraps", () => {
  const text = "The microphone stopped. The recording is kept.";
  render(
    <Composer
      onSubmit={vi.fn()}
      dictation={{
        state: "line",
        icon: "alert",
        text,
        onCancel: vi.fn(),
        action: { label: "Try again", onAction: vi.fn() },
      }}
    />,
  );
  expect(screen.getByText(text).className).toContain("py-2");
});

it("offers a Live Call only with a configured empty Composer", () => {
  const start = vi.fn();
  const view = render(<Composer />);
  expect(screen.queryByLabelText("Start a Live Call")).toBeNull();
  view.rerender(<Composer onCall={start} />);
  fireEvent.click(screen.getByLabelText("Start a Live Call"));
  expect(start).toHaveBeenCalledOnce();
  view.rerender(<Composer key="draft" defaultValue="Hello" onCall={start} />);
  expect(screen.queryByLabelText("Start a Live Call")).toBeNull();
});
