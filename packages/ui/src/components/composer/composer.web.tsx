import { draftAppLogos } from "./app-mention";
import { Extension, type Editor, type Range } from "@tiptap/core";
import Placeholder from "@tiptap/extension-placeholder";
import { Markdown } from "@tiptap/markdown";
import { EditorContent, useEditor } from "@tiptap/react";
import { Plugin, type EditorState } from "@tiptap/pm/state";
import StarterKit from "@tiptap/starter-kit";
import type { SuggestionKeyDownProps, SuggestionProps } from "@tiptap/suggestion";
import { cn } from "../../lib/cn";
import { ArrowUp, AudioLines, Mic, Plus, Square, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { AttachmentTile, AttachmentTiles } from "../chat/attachment-tile";
import { ProgressRing } from "../chat/progress-ring";
import { Quote } from "../chat/quote";
import { Button } from "../ui/button";
import type { ComposerMention, ComposerProps } from "./composer.types";
import { DictationBar } from "./dictation-bar";
import { Picker } from "./picker";
import {
  ComposerMention as MentionNode,
  canMention,
  dropFileName,
  fileNamesExtension,
  isFileNameChange,
  syncFileNames,
  type PickCommand,
} from "./file-mention";
import { keepKnownFileNames } from "./file-names";
import { filterPickerItems, knownFiles } from "./filter";
import { useOnePress } from "./one-press";
import type { PickerItem } from "./picker.types";

type Trigger = "@" | "/";

interface PickerState {
  trigger: Trigger;
  query: string;
  index: number;
}

function collectMentions(editor: Editor): ComposerMention[] {
  const out: ComposerMention[] = [];
  editor.state.doc.descendants((node) => {
    if (node.type.name === "mention" && !node.attrs.file) {
      out.push({
        trigger: node.attrs.mentionSuggestionChar === "/" ? "/" : "@",
        id: String(node.attrs.id),
        label: String(node.attrs.label ?? node.attrs.id),
      });
    }
  });
  return out;
}

/** Adds spoken words at the end, as plain text and with a space before them. */
function addWords(editor: Editor, words: string): void {
  const { doc } = editor.state;
  const last = doc.lastChild;
  if (last?.type.name !== "paragraph") {
    editor.commands.insertContentAt(doc.content.size, { type: "paragraph", content: [{ type: "text", text: words }] });
    return;
  }
  const space = last.content.size > 0 && !/\s$/.test(last.textContent) ? " " : "";
  editor.commands.insertContentAt(doc.content.size - 1, { type: "text", text: space + words });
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
  sendWith = "enter",
  onSubmit,
  onChange,
  onStop,
  sending,
  onCancelSend,
  clearKey,
  onAttach,
  attachOff = false,
  attachments = [],
  onOpenAttachment,
  onRemoveAttachment,
  onRetryAttachment,
  quote,
  onRemoveQuote,
  onPickerOpen,
  mentionItems = [],
  skillItems = [],
  onEditLast,
  onCall,
  onMic,
  dictation,
  addText,
  onAdded,
  defaultValue,
  docked,
  viewport = "desktop",
  autoFocus = false,
  disabled = false,
  sendDisabled = false,
  className,
}: ComposerProps) {
  const [suggest, setPicker] = useState<PickerState | null>(null);
  const choices = suggest?.trigger === "@" ? mentionItems : skillItems;
  // The list can arrive after the User types the trigger or changes the search.
  const picker = suggest && choices.length ? { ...suggest, items: filterPickerItems(choices, suggest.query) } : null;
  const [empty, setEmpty] = useState(!defaultValue);
  const [multiline, setMultiline] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const onePress = useOnePress();
  /** The User sent the message before Send was ready. An edit cancels it. */
  const early = useRef(false);

  // Live values for the editor extensions, which are created once.
  const live = useRef({
    placeholder,
    sendWith,
    items: { "@": mentionItems, "/": skillItems } as Record<Trigger, readonly PickerItem[]>,
    picker,
    onPickerOpen,
    command: null as PickCommand | null,
    files: new Set<string>() as ReadonlySet<string>,
    /** The tile that the User drags. */
    dragged: null as { id: string; label: string } | null,
    submit: () => false as boolean,
    onEditLast,
    onAttach,
    onChange,
    removeQuote: undefined as (() => void) | undefined,
    locked: false,
  });
  const locked = sending !== undefined;
  const files = knownFiles(mentionItems);
  live.current.files = files;
  live.current.locked = locked;
  live.current.placeholder = placeholder;
  live.current.sendWith = sendWith;
  live.current.items = { "@": mentionItems, "/": skillItems };
  live.current.picker = picker;
  live.current.onPickerOpen = onPickerOpen;
  live.current.onEditLast = onEditLast;
  live.current.onAttach = onAttach;
  live.current.onChange = onChange;
  live.current.removeQuote = quote && !locked ? onRemoveQuote : undefined;

  const pick = (item: PickerItem) =>
    live.current.command?.({ id: item.id, label: item.label, file: item.file !== undefined });

  const suggestion = (trigger: Trigger) => ({
    char: trigger,
    allow: ({ state, range }: { state: EditorState; range: Range }) =>
      (!!live.current.onPickerOpen || live.current.items[trigger].length > 0) && canMention(state, range.from),
    items: () => [],
    render: () => ({
      onStart: (props: SuggestionProps<PickerItem>) => {
        live.current.command = props.command as PickCommand;
        live.current.onPickerOpen?.(trigger);
        setPicker({ trigger, query: props.query, index: 0 });
      },
      onUpdate: (props: SuggestionProps<PickerItem>) => {
        live.current.command = props.command as PickCommand;
        setPicker({ trigger, query: props.query, index: 0 });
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
          if (item) pick(item);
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
    content: keepKnownFileNames(defaultValue ?? "", files),
    contentType: "markdown",
    extensions: [
      StarterKit.configure({
        heading: false,
        horizontalRule: false,
        link: { openOnClick: false, autolink: true, linkOnPaste: true },
      }),
      Markdown,
      Placeholder.configure({ placeholder: () => live.current.placeholder }),
      MentionNode.configure({ suggestions: [suggestion("@"), suggestion("/")] }),
      draftAppLogos,
      fileNamesExtension(() => live.current.files),
      Extension.create({
        name: "composerKeys",
        addKeyboardShortcuts() {
          return {
            // In an open list, each Enter selects a row.
            "Mod-Enter": () => (live.current.picker?.items.length ? false : live.current.submit()),
            // Always a new line, also while a list is open.
            "Shift-Enter": ({ editor: e }) => {
              if (e.isActive("codeBlock")) return e.commands.newlineInCode();
              if (e.isActive("listItem") || e.isActive("blockquote")) return e.commands.setHardBreak();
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
              return live.current.sendWith === "enter" ? live.current.submit() : false;
            },
            Escape: () => {
              // The first Esc closes the open list.
              if (live.current.picker || !live.current.removeQuote) return false;
              live.current.removeQuote();
              return true;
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
          new Plugin({ filterTransaction: (tr) => !tr.docChanged || !live.current.locked || isFileNameChange(tr) }),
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
      handleDrop: (view, event) => {
        const { dragged } = live.current;
        live.current.dragged = null;
        const files = Array.from(event.dataTransfer?.files ?? []);
        // Files of the device win: a tile that went away during its drag sends no `dragend`.
        if (dragged && files.length === 0) {
          event.preventDefault();
          if (!live.current.locked) dropFileName(view, event, dragged);
          return true;
        }
        if (files.length === 0 || !live.current.onAttach) return false;
        event.preventDefault();
        event.stopPropagation();
        live.current.onAttach(files);
        return true;
      },
    },
    onUpdate: ({ editor: e }) => {
      onePress.edited();
      early.current = false;
      setEmpty(e.isEmpty);
      setMultiline(e.view.dom.scrollHeight > 28);
      live.current.onChange?.(e.isEmpty ? "" : e.getMarkdown());
    },
  });

  const failed = attachments.some((a) => a.state === "error");
  const uploading = attachments.some((a) => a.state === "uploading" || a.state === "waiting");
  const complete = !disabled && !failed && !locked && (!empty || attachments.length > 0);
  const canSend = complete && !sendDisabled;
  live.current.submit = () => {
    if (locked) return true;
    if (!editor || !complete) return false;
    if (sendDisabled) {
      early.current = true;
      return true;
    }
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
    if (sendDisabled || !early.current) return;
    early.current = false;
    live.current.submit();
  }, [sendDisabled]);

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

  // While the message waits for its files, the text does not change: the words wait too.
  const added = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (addText === undefined) added.current = undefined;
    if (!editor || !addText || locked || added.current === addText) return;
    added.current = addText;
    addWords(editor, addText);
    onAdded?.();
  }, [editor, addText, locked, onAdded]);

  // A `line` stays above the Composer, so the User can still type and stop the Bot.
  const speaking = dictation !== undefined && dictation.state !== "line";
  const spoke = useRef(false);
  useEffect(() => {
    if (spoke.current && !dictation) editor?.commands.focus("end");
    spoke.current = speaking;
  }, [editor, dictation, speaking]);

  const shownQuote = useRef(quote);
  useEffect(() => {
    if (!editor || shownQuote.current === quote) return;
    shownQuote.current = quote;
    if (quote) editor.commands.focus("end");
  }, [editor, quote]);

  const fileIds = [...files].join(" ");
  useEffect(() => {
    if (editor) syncFileNames(editor, live.current.files);
  }, [editor, fileIds]);

  const running = state === "running";
  const expanded = attachments.length > 0 || quote !== undefined || multiline;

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
      {dictation ? <DictationBar dictation={dictation} /> : null}
      <div className="relative" hidden={speaking}>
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
            "db-composer flex w-full flex-col gap-2 border border-input bg-card p-2 shadow-md transition-[border-radius]",
            expanded ? "rounded-3xl" : "rounded-control",
          )}
          onClick={(e) => {
            if (e.target === e.currentTarget) editor?.commands.focus("end");
          }}
        >
          {quote ? (
            <Quote
              text={quote.text}
              authorName={quote.authorName}
              disabled={locked}
              onRemove={() => {
                onRemoveQuote?.();
                editor?.commands.focus();
              }}
            />
          ) : null}
          {attachments.length > 0 ? (
            <AttachmentTiles>
              {attachments.map((a) => (
                <AttachmentTile
                  key={a.id}
                  attachment={a}
                  onDrag={
                    files.has(a.id)
                      ? (dragging) => {
                          live.current.dragged = dragging ? { id: a.id, label: a.name } : null;
                        }
                      : undefined
                  }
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
                disabled={disabled || locked || attachOff || !onAttach}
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
                {onCall && empty && !expanded && !locked && !disabled ? (
                  <Button size="icon-sm" aria-label="Start a Live Call" onClick={onCall} className="rounded-control">
                    <AudioLines />
                  </Button>
                ) : (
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
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
