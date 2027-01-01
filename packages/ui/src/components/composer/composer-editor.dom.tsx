"use dom";

/**
 * Mobile Composer editor: Tiptap 3 inside an Expo DOM component (the one DOM exception, ADR 0004).
 * The native `Composer` (composer.native.tsx) draws the pill, buttons and the `@`/`/` picker; this
 * file is only the text area. Bridge (docs/roadmap/phase-2.md M4):
 * - `width: 100%` root; a `ResizeObserver` reports the height, clamped to 40–220 px (`onHeight`).
 * - `onReady` fires once per mount (idempotent) after Tiptap starts; native falls back to a
 *   `TextInput` when it never arrives within 8 s.
 * - Payload is Markdown + mentions + the Tiptap JSON (`onSubmitPayload`).
 * - `pre`/`code` turn autocapitalize and autocorrect off; native shows an exit-code-block button.
 * Only a default export and types are allowed in a "use dom" file.
 */
import { geist, geistMono } from "@duckbot/tokens/editor-fonts";
import { draftAppLogos } from "./app-mention";
import { Extension, type Editor, type JSONContent, type Range } from "@tiptap/core";
import Placeholder from "@tiptap/extension-placeholder";
import { Markdown } from "@tiptap/markdown";
import { EditorContent, useEditor } from "@tiptap/react";
import { Plugin, type EditorState } from "@tiptap/pm/state";
import StarterKit from "@tiptap/starter-kit";
import type { SuggestionProps } from "@tiptap/suggestion";
import { useDOMImperativeHandle, type DOMImperativeFactory, type DOMProps } from "expo/dom";
import { useEffect, useRef, type Ref } from "react";
import {
  ComposerMention as MentionNode,
  canMention,
  fileNamesExtension,
  isFileNameChange,
  syncFileNames,
  type PickCommand,
} from "./file-mention";
import { keepKnownFileNames } from "./file-names";

export type EditorTrigger = "@" | "/";

export interface EditorMention {
  trigger: EditorTrigger;
  id: string;
  label: string;
}

export interface EditorPayload {
  markdown: string;
  mentions: EditorMention[];
  json: JSONContent;
  /** Files are not ready: the editor keeps the text until `clear`. */
  kept?: boolean;
}

export interface EditorStatus {
  empty: boolean;
  multiline: boolean;
  inCode: boolean;
}

export interface EditorTheme {
  foreground: string;
  muted: string;
  mutedForeground: string;
  secondary: string;
  secondaryForeground: string;
  border: string;
}

/** Native → editor commands. Arguments cross the bridge as JSON. */
export interface ComposerEditorRef {
  submit(): void;
  clear(): void;
  pick(id: string, label: string): void;
  exitCodeBlock(): void;
  focus(): void;
  blur(): void;
}

export interface ComposerEditorProps {
  ref?: Ref<ComposerEditorRef>;
  dom?: DOMProps;
  placeholder: string;
  defaultValue?: string;
  disabled?: boolean;
  autoFocus?: boolean;
  /** `@` and `/` open the picker only when the matching list has rows. */
  hasMentions: boolean;
  hasSkills: boolean;
  /** Ids of the files that the text can name. */
  fileIds?: string[];
  uploadsReady?: boolean;
  hasFiles?: boolean;
  /** An upload failed, so the message cannot go out. */
  uploadFailed?: boolean;
  /** A message waits for its files: the text does not change. */
  locked?: boolean;
  theme: EditorTheme;
  onReady: () => Promise<void>;
  transcript?: string | undefined;
  onAppended?: () => Promise<void>;
  onHeight: (height: number) => Promise<void>;
  onStatus: (status: EditorStatus) => Promise<void>;
  /** `null` closes the picker. */
  onSuggest: (suggestion: { trigger: EditorTrigger; query: string } | null) => Promise<void>;
  onSubmitPayload: (payload: EditorPayload) => Promise<void>;
  onChange?: (markdown: string) => Promise<void>;
  onEditLast: () => Promise<void>;
  /** Esc on a hardware keyboard. */
  onEscape: () => Promise<void>;
}

const NO_FILES: string[] = [];
const MIN_HEIGHT = 40;
const MAX_HEIGHT = 220;

function collectMentions(editor: Editor): EditorMention[] {
  const out: EditorMention[] = [];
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

function css(t: EditorTheme): string {
  return `
@font-face { font-family: "Geist Variable"; src: url("${geist}") format("woff2"); font-weight: 100 900; font-display: swap; }
@font-face { font-family: "Geist Mono Variable"; src: url("${geistMono}") format("woff2"); font-weight: 100 900; font-display: swap; }
html, body { margin: 0; padding: 0; background: transparent; width: 100%; overflow: hidden;
  -webkit-tap-highlight-color: transparent; -webkit-text-size-adjust: 100%; }
* { box-sizing: border-box; }
#db-root { width: 100%; min-height: ${MIN_HEIGHT}px; display: flex; align-items: center; }
#db-root > div { width: 100%; }
.tiptap { position: relative; outline: none; max-height: ${MAX_HEIGHT}px; overflow-y: auto; padding: 10px 0;
  font: 400 14px/20px "Geist Variable", Geist, system-ui, sans-serif; color: ${t.foreground}; word-break: break-word; caret-color: ${t.foreground}; }
.tiptap p { margin: 0; }
/* One-line placeholder. Absolute (not float + height 0): with overflow hidden for the ellipsis, a 0 px
   float clips the text away (seen on device). */
.tiptap p.is-editor-empty:first-child::before { content: attr(data-placeholder); position: absolute; left: 0; right: 0;
  pointer-events: none; color: ${t.mutedForeground}; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tiptap code { font-family: "Geist Mono Variable", GeistMono, ui-monospace, monospace; font-size: 0.875em; border-radius: 4px; background: ${t.muted}; padding: 0 0.25em; }
.tiptap pre { font-family: "Geist Mono Variable", GeistMono, ui-monospace, monospace; border-radius: 12px; background: ${t.muted}; padding: 8px 12px; margin: 4px 0; white-space: pre-wrap; }
.tiptap pre code { background: none; padding: 0; }
.tiptap blockquote { border-left: 2px solid ${t.border}; padding-left: 12px; margin: 4px 0; color: ${t.mutedForeground}; }
.tiptap ul { list-style: disc; padding-left: 20px; margin: 4px 0; }
.tiptap ol { list-style: decimal; padding-left: 20px; margin: 4px 0; }
.tiptap [data-app-logo][data-letter]::before { content: attr(data-letter); }
.tiptap .db-mention { border-radius: 9999px; background: ${t.secondary}; color: ${t.secondaryForeground}; padding: 1px 6px; font-weight: 500; }
`;
}

export default function ComposerEditor({
  ref,
  placeholder,
  defaultValue,
  disabled = false,
  autoFocus = false,
  hasMentions,
  hasSkills,
  fileIds = NO_FILES,
  uploadsReady = true,
  hasFiles = false,
  uploadFailed = false,
  locked = false,
  theme,
  onReady,
  transcript,
  onAppended,
  onHeight,
  onStatus,
  onSuggest,
  onSubmitPayload,
  onChange,
  onEditLast,
  onEscape,
}: ComposerEditorProps) {
  const files = useRef({ uploadsReady, hasFiles, uploadFailed, locked });
  files.current = { uploadsReady, hasFiles, uploadFailed, locked };
  const lastKept = useRef({ markdown: "", at: 0 });
  const root = useRef<HTMLDivElement>(null);
  const ready = useRef(false);
  const wasInCodeBlock = useRef(false);
  const live = useRef({
    placeholder,
    has: { "@": hasMentions, "/": hasSkills } as Record<EditorTrigger, boolean>,
    command: null as PickCommand | null,
    files: new Set(fileIds) as ReadonlySet<string>,
    suggesting: false,
    onChange,
  });
  live.current.files = new Set(fileIds);
  live.current.placeholder = placeholder;
  live.current.has = { "@": hasMentions, "/": hasSkills };
  live.current.onChange = onChange;

  const suggestion = (trigger: EditorTrigger) => ({
    char: trigger,
    allow: ({ state, range }: { state: EditorState; range: Range }) =>
      live.current.has[trigger] && canMention(state, range.from),
    // Native filters and draws the picker; the editor only reports the query.
    items: () => [],
    render: () => ({
      onStart: (props: SuggestionProps<unknown>) => {
        live.current.command = props.command as PickCommand;
        live.current.suggesting = true;
        void onSuggest({ trigger, query: props.query });
      },
      onUpdate: (props: SuggestionProps<unknown>) => {
        live.current.command = props.command as PickCommand;
        void onSuggest({ trigger, query: props.query });
      },
      onExit: () => {
        live.current.command = null;
        live.current.suggesting = false;
        void onSuggest(null);
      },
    }),
  });

  const editor = useEditor({
    immediatelyRender: true,
    editable: !disabled,
    autofocus: autoFocus ? "end" : false,
    content: keepKnownFileNames(defaultValue ?? "", live.current.files),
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
            // Phone keyboards: Enter is a new line, Send is the button. A hardware keyboard sends with Mod-Enter.
            "Mod-Enter": () => {
              submit();
              return true;
            },
            "Shift-Enter": ({ editor: e }) => {
              if (e.isActive("codeBlock") || e.isActive("listItem") || e.isActive("blockquote")) return false;
              return e.commands.splitBlock();
            },
            Enter: ({ editor: e }) => {
              if (live.current.suggesting || e.isActive("codeBlock")) return false;
              const { $from } = e.state.selection;
              const match = $from.parent.isTextblock ? $from.parent.textContent.match(/^```([a-zA-Z0-9_-]*)$/) : null;
              if (!match) return false;
              return e
                .chain()
                .focus()
                .deleteRange({ from: $from.start(), to: $from.end() })
                .setCodeBlock(match[1] ? { language: match[1] } : undefined)
                .run();
            },
            Escape: () => {
              if (live.current.suggesting) return false;
              void onEscape();
              return true;
            },
            ArrowUp: ({ editor: e }) => {
              if (live.current.suggesting || !e.isEmpty) return false;
              void onEditLast();
              return true;
            },
          };
        },
        addProseMirrorPlugins: () => [
          new Plugin({ filterTransaction: (tr) => !tr.docChanged || !files.current.locked || isFileNameChange(tr) }),
        ],
      }),
    ],
    editorProps: {
      attributes: {
        "aria-label": placeholder,
        "aria-multiline": "true",
        role: "textbox",
        autocapitalize: "sentences",
        spellcheck: "true",
      },
    },
    onCreate: () => {
      if (ready.current) return;
      ready.current = true;
      void onReady();
    },
    onUpdate: ({ editor: e }) => {
      void live.current.onChange?.(e.isEmpty ? "" : e.getMarkdown());
    },
    onTransaction: ({ editor: e }) => {
      const inCodeBlock = e.isActive("codeBlock");
      const inCode = inCodeBlock || e.isActive("code");
      const dom = e.view.dom as HTMLElement;
      dom.setAttribute("autocapitalize", inCode ? "off" : "sentences");
      dom.setAttribute("autocorrect", inCode ? "off" : "on");
      dom.setAttribute("spellcheck", inCode ? "false" : "true");
      // Android keyboards (Gboard) read these hints only when an input starts; Chromium does not
      // restart input on an attribute change (on device Gboard kept capitalising inside code).
      // Restrict the blur/focus restart to codeBlock transitions so typing inline `code` marks
      // does not dismiss the Android soft keyboard.
      if (wasInCodeBlock.current !== inCodeBlock) {
        wasInCodeBlock.current = inCodeBlock;
        if (e.isFocused) {
          dom.blur();
          setTimeout(() => e.view.focus(), 50);
        }
      }
      void onStatus({ empty: e.isEmpty, multiline: dom.scrollHeight > 44, inCode });
    },
  });

  function submit() {
    if (!editor) return;
    const markdown = editor.getMarkdown().trim();
    const mentions = collectMentions(editor);
    const json = editor.getJSON();
    const { uploadsReady: allReady, uploadFailed: failed, locked: waits, hasFiles: some } = files.current;
    if (failed || waits || (markdown === "" && !some)) return;
    if (!allReady) {
      // `locked` and `clear` come over the bridge later. A second tap must not send the same text again.
      const quick = lastKept.current.markdown === markdown && Date.now() - lastKept.current.at < 500;
      if (quick) return;
      lastKept.current = { markdown, at: Date.now() };
      void onSubmitPayload({ markdown, mentions, json, kept: true });
      return;
    }
    void onSubmitPayload({ markdown, mentions, json });
    editor.commands.clearContent(true);
  }

  // The words and the unlocked state must cross the bridge together. An earlier command can
  // reach the editor while its transaction filter still blocks changes.
  const appended = useRef(false);
  useEffect(() => {
    if (!transcript) {
      appended.current = false;
      return;
    }
    if (!editor || locked || appended.current) return;
    const ok = editor
      .chain()
      .focus("end")
      .insertContent({ type: "text", text: (editor.isEmpty ? "" : " ") + transcript })
      .run();
    if (ok) {
      appended.current = true;
      void onAppended?.();
    }
  }, [editor, locked, transcript, onAppended]);

  const commands: ComposerEditorRef = {
    submit,
    clear: () => {
      files.current.locked = false;
      editor?.commands.clearContent(true);
    },
    pick: (id, label) => {
      live.current.command?.({ id, label, file: live.current.files.has(id) });
    },
    exitCodeBlock: () => {
      if (!editor) return;
      if (!editor.chain().focus().exitCode().run()) editor.chain().focus().toggleCodeBlock().run();
    },
    focus: () => {
      if (!editor) return;
      // Back can hide the Android keyboard while the editor still has DOM focus.
      // Restart input after the Reply menu releases focus.
      editor.view.dom.blur();
      requestAnimationFrame(() => {
        if (!editor.isDestroyed) editor.commands.focus("end");
      });
    },
    blur: () => {
      editor?.commands.blur();
    },
  };
  // The bridge types every command as `(...args: JSONValue[]) => void`; ours take strings only.
  useDOMImperativeHandle(
    ref as unknown as Ref<DOMImperativeFactory>,
    () => commands as unknown as DOMImperativeFactory,
    [editor],
  );

  useEffect(() => {
    editor?.setEditable(!disabled);
  }, [editor, disabled]);

  const known = fileIds.join(" ");
  useEffect(() => {
    if (editor) syncFileNames(editor, live.current.files);
  }, [editor, known]);

  // Height bridge: the native view follows the content, 40–220 px.
  useEffect(() => {
    const el = root.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    let last = 0;
    const observer = new ResizeObserver(() => {
      const height = Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, Math.ceil(el.getBoundingClientRect().height)));
      if (height !== last) {
        last = height;
        void onHeight(height);
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [onHeight]);

  return (
    <div id="db-root" ref={root} style={{ width: "100%" }} onClick={() => editor?.commands.focus()}>
      <style>{css(theme)}</style>
      <EditorContent editor={editor} style={{ width: "100%" }} />
    </div>
  );
}
