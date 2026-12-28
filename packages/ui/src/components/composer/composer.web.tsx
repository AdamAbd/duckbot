import { Extension, type Editor } from "@tiptap/core";
import Mention from "@tiptap/extension-mention";
import Placeholder from "@tiptap/extension-placeholder";
import { Markdown } from "@tiptap/markdown";
import { EditorContent, useEditor } from "@tiptap/react";
import { Plugin } from "@tiptap/pm/state";
import StarterKit from "@tiptap/starter-kit";
import type { SuggestionKeyDownProps, SuggestionProps } from "@tiptap/suggestion";
import { cn } from "../../lib/cn";
import { ArrowUp, Mic, Plus, Square, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { AttachmentTile, AttachmentTiles } from "../chat/attachment-tile";
import { ProgressRing } from "../chat/progress-ring";
import { Button } from "../ui/button";
import type { ComposerMention, ComposerProps } from "./composer.types";
import { Picker } from "./picker";
import { filterPickerItems, mentionMarkdown } from "./filter";
import { useOnePress } from "./one-press";
import type { PickerItem } from "./picker.types";

type Trigger = "@" | "/";

interface PickerState {
  trigger: Trigger;
  items: PickerItem[];
  index: number;
}

function collectMentions(editor: Editor): ComposerMention[] {
  const out: ComposerMention[] = [];
  editor.state.doc.descendants((node) => {
    if (node.type.name === "mention") {
      out.push({
        trigger: node.attrs.mentionSuggestionChar === "/" ? "/" : "@",
        id: String(node.attrs.id),
        label: String(node.attrs.label ?? node.attrs.id),
      });
    }
  });
  return out;
}

/**
 * Quiet-pill Composer (Tiptap 3): one 48 px pill with `+`, the editor, mic and a round Send.
 * While the Bot works (`state="running"`) a round Stop replaces Send; messages still send (they steer).
 * While a message waits for its files (`sending`), Send is a stop button with a progress ring.
 * Auto-markdown and shortcuts follow harness.md#composer. `@`/`/` open the 640 picker 8 px above.
 */
export function Composer({
  placeholder = "Message",
  state = "idle",
  onSubmit,
  onChange,
  onStop,
  sending,
  onCancelSend,
  clearKey,
  onAttach,
  attachments = [],
  onOpenAttachment,
  onRemoveAttachment,
  onRetryAttachment,
  mentionItems = [],
  skillItems = [],
  onEditLast,
  onMic,
  defaultValue,
  docked,
  viewport = "desktop",
  autoFocus = false,
  disabled = false,
  className,
}: ComposerProps) {
  const [picker, setPicker] = useState<PickerState | null>(null);
  const [empty, setEmpty] = useState(!defaultValue);
  const [multiline, setMultiline] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const onePress = useOnePress();

  // Live values for the editor extensions, which are created once.
  const live = useRef({
    placeholder,
    items: { "@": mentionItems, "/": skillItems } as Record<Trigger, readonly PickerItem[]>,
    picker: null as PickerState | null,
    command: null as ((item: { id: string; label: string }) => void) | null,
    submit: () => false as boolean,
    onEditLast,
    onAttach,
    onChange,
    locked: false,
  });
  const locked = sending !== undefined;
  live.current.locked = locked;
  live.current.placeholder = placeholder;
  live.current.items = { "@": mentionItems, "/": skillItems };
  live.current.picker = picker;
  live.current.onEditLast = onEditLast;
  live.current.onAttach = onAttach;
  live.current.onChange = onChange;

  const suggestion = (trigger: Trigger) => ({
    char: trigger,
    allow: () => live.current.items[trigger].length > 0,
    items: ({ query }: { query: string }) => filterPickerItems(live.current.items[trigger], query),
    render: () => ({
      onStart: (props: SuggestionProps<PickerItem>) => {
        live.current.command = props.command as (item: { id: string; label: string }) => void;
        setPicker({ trigger, items: props.items, index: 0 });
      },
      onUpdate: (props: SuggestionProps<PickerItem>) => {
        live.current.command = props.command as (item: { id: string; label: string }) => void;
        setPicker({ trigger, items: props.items, index: 0 });
      },
      onKeyDown: ({ event }: SuggestionKeyDownProps) => {
        const current = live.current.picker;
        if (!current) return false;
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          const step = event.key === "ArrowDown" ? 1 : -1;
          const count = Math.max(current.items.length, 1);
          setPicker({ ...current, index: (current.index + step + count) % count });
          return true;
        }
        if (event.key === "Enter" || event.key === "Tab") {
          const item = current.items[current.index];
          if (item) live.current.command?.({ id: item.id, label: item.label });
          return true;
        }
        if (event.key === "Escape") {
          setPicker(null);
          return true;
        }
        return false;
      },
      onExit: () => {
        live.current.command = null;
        setPicker(null);
      },
    }),
  });

  const editor = useEditor({
    immediatelyRender: false,
    editable: !disabled,
    autofocus: autoFocus ? "end" : false,
    content: defaultValue ?? "",
    contentType: "markdown",
    extensions: [
      StarterKit.configure({
        heading: false,
        horizontalRule: false,
        link: { openOnClick: false, autolink: true, linkOnPaste: true },
      }),
      Markdown,
      Placeholder.configure({ placeholder: () => live.current.placeholder }),
      Mention.extend({
        renderMarkdown: (node: { attrs?: { mentionSuggestionChar?: string; label?: string; id?: string } }) =>
          mentionMarkdown(node.attrs),
      }).configure({
        HTMLAttributes: { class: "db-mention" },
        deleteTriggerWithBackspace: true,
        suggestions: [suggestion("@"), suggestion("/")],
      }),
      Extension.create({
        name: "composerKeys",
        addKeyboardShortcuts() {
          return {
            "Mod-Enter": () => live.current.submit(),
            "Shift-Enter": ({ editor: e }) => {
              if (e.isActive("codeBlock") || e.isActive("listItem") || e.isActive("blockquote")) return false;
              return e.commands.splitBlock();
            },
            Enter: ({ editor: e }) => {
              if (live.current.picker) return false;
              if (e.isActive("codeBlock") || e.isActive("listItem") || e.isActive("blockquote")) return false;
              const { $from } = e.state.selection;
              const match = $from.parent.isTextblock ? $from.parent.textContent.match(/^```([a-zA-Z0-9_-]*)$/) : null;
              if (match) {
                return e
                  .chain()
                  .focus()
                  .deleteRange({ from: $from.start(), to: $from.end() })
                  .setCodeBlock(match[1] ? { language: match[1] } : undefined)
                  .run();
              }
              return live.current.submit();
            },
            ArrowUp: ({ editor: e }) => {
              if (live.current.picker || !e.isEmpty || !live.current.onEditLast) return false;
              live.current.onEditLast();
              return true;
            },
          };
        },
        // The editor keeps the focus during the wait, but its text does not change.
        addProseMirrorPlugins: () => [
          new Plugin({ filterTransaction: (tr) => !tr.docChanged || !live.current.locked }),
        ],
      }),
    ],
    editorProps: {
      attributes: {
        "aria-label": placeholder,
        "aria-multiline": "true",
        role: "textbox",
        class: "max-h-[200px] min-h-6 overflow-y-auto py-0.5 text-sm leading-5 break-words outline-none",
      },
      handlePaste: (_view, event) => {
        const files = Array.from(event.clipboardData?.files ?? []);
        if (files.length === 0 || !live.current.onAttach) return false;
        live.current.onAttach(files);
        return true;
      },
      handleDrop: (_view, event) => {
        const files = Array.from(event.dataTransfer?.files ?? []);
        if (files.length === 0 || !live.current.onAttach) return false;
        event.preventDefault();
        event.stopPropagation();
        live.current.onAttach(files);
        return true;
      },
    },
    onUpdate: ({ editor: e }) => {
      onePress.edited();
      setEmpty(e.isEmpty);
      setMultiline(e.view.dom.scrollHeight > 28);
      live.current.onChange?.(e.isEmpty ? "" : e.getMarkdown());
    },
  });

  const failed = attachments.some((a) => a.state === "error");
  const uploading = attachments.some((a) => a.state === "uploading" || a.state === "waiting");
  const canSend = !disabled && !failed && !locked && (!empty || attachments.length > 0);
  live.current.submit = () => {
    if (locked) return true;
    if (!editor || !canSend) return false;
    const markdown = editor.getMarkdown().trim();
    const mentions = collectMentions(editor);
    if (uploading) {
      onSubmit?.({ markdown, mentions, kept: true });
      return true;
    }
    onSubmit?.({ markdown, mentions });
    editor.commands.clearContent(true);
    return true;
  };

  useEffect(() => {
    editor?.setEditable(!disabled);
  }, [editor, disabled]);

  useEffect(() => {
    editor?.view.dom.setAttribute("aria-readonly", String(locked));
  }, [editor, locked]);

  const cleared = useRef(clearKey);
  useEffect(() => {
    if (!editor || cleared.current === clearKey) return;
    cleared.current = clearKey;
    editor.commands.clearContent(true);
  }, [editor, clearKey]);

  const running = state === "running";
  const expanded = attachments.length > 0 || multiline;
  const pick = (item: PickerItem) => live.current.command?.({ id: item.id, label: item.label });

  return (
    <div
      data-slot="composer-area"
      className={cn(
        "flex w-full flex-col gap-2",
        viewport === "mobile" ? "max-w-mobile-content" : "max-w-chat-column",
        className,
      )}
    >
      {docked}
      <div className="relative">
        {picker ? (
          <div className="absolute inset-x-0 bottom-full z-50 mb-2">
            <Picker
              items={picker.items}
              activeIndex={picker.index}
              onPick={pick}
              onHover={(index) => setPicker({ ...picker, index })}
            />
          </div>
        ) : null}
        <div
          data-slot="composer"
          data-state={running ? "running" : attachments.length > 0 ? "attachments" : "idle"}
          className={cn(
            "db-composer flex w-full flex-col gap-2 border border-input bg-background p-2 shadow-md transition-[border-radius]",
            expanded ? "rounded-surface" : "rounded-control",
          )}
          onClick={(e) => {
            if (e.target === e.currentTarget) editor?.commands.focus("end");
          }}
        >
          {attachments.length > 0 ? (
            <AttachmentTiles>
              {attachments.map((a) => (
                <AttachmentTile
                  key={a.id}
                  attachment={a}
                  onOpen={onOpenAttachment ? () => onOpenAttachment(a.id) : undefined}
                  onRetry={onRetryAttachment ? () => onRetryAttachment(a.id) : undefined}
                  onRemove={onRemoveAttachment ? () => onRemoveAttachment(a.id) : undefined}
                />
              ))}
            </AttachmentTiles>
          ) : null}
          <div className={cn("flex gap-1", expanded ? "items-end" : "items-center")}>
            {running && locked ? (
              // Stop ends the work of the Bot. This × cancels only the message, and the text keeps its width.
              <span className="relative inline-flex shrink-0">
                <Button size="icon-sm" aria-label="Cancel send" onClick={onCancelSend} className="rounded-control">
                  <X className="size-3!" />
                </Button>
                <ProgressRing variant="button" value={sending.progress} label="Uploading files" />
              </span>
            ) : (
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Add files"
                disabled={disabled || locked || !onAttach}
                onClick={() => fileInput.current?.click()}
              >
                <Plus />
              </Button>
            )}
            <input
              ref={fileInput}
              type="file"
              accept=".txt,.md,.csv,.json,.pdf,image/png,image/jpeg,image/webp"
              multiple
              hidden
              onChange={(e) => {
                const files = Array.from(e.target.files ?? []);
                if (files.length > 0) onAttach?.(files);
                e.target.value = "";
              }}
            />
            <EditorContent editor={editor} className="min-w-0 flex-1 self-center px-1" />
            {running ? (
              <Button
                size="icon-sm"
                aria-label="Stop"
                onClick={() => onePress.press("stop", () => onStop?.())}
                className="rounded-control"
              >
                <Square className="size-3! fill-current" />
              </Button>
            ) : (
              <>
                {onMic ? (
                  <Button variant="ghost" size="icon-sm" aria-label="Dictate" onClick={onMic}>
                    <Mic />
                  </Button>
                ) : null}
                <span className="relative inline-flex shrink-0">
                  <Button
                    size="icon-sm"
                    aria-label={locked ? "Cancel send" : "Send"}
                    disabled={!locked && !canSend}
                    onClick={() =>
                      locked
                        ? onePress.press("cancel", () => onCancelSend?.())
                        : onePress.press("send", () => live.current.submit())
                    }
                    // A key that stays down must not send and cancel again and again.
                    onKeyDown={(e) => {
                      if (e.repeat) e.preventDefault();
                    }}
                    className="rounded-control"
                  >
                    {locked ? <Square className="size-2! fill-current" /> : <ArrowUp />}
                  </Button>
                  {locked ? <ProgressRing variant="button" value={sending.progress} label="Uploading files" /> : null}
                </span>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
