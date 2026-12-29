/**
 * Mobile Composer: the same quiet pill as web (`+`, editor, mic, round Send / Stop) drawn natively.
 * The editor is Tiptap inside an Expo DOM component (`composer-editor.dom.tsx`); if it is not ready
 * within 8 s (old WebView, blocked JS) a native `TextInput` takes its place with the same props.
 */
import { ArrowUp, Check, Mic, Plus, Square, SquareArrowOutUpRight, X } from "lucide-react-native";
import * as React from "react";
import { TextInput, View } from "react-native";
import { tokens } from "@duckbot/tokens";
import { useUniwind } from "uniwind";
import { COLOR, Icon, Text, cn } from "../../lib/rn";
import { AttachmentTile, AttachmentTiles } from "../chat/attachment-tile.native";
import { ProgressRing } from "../chat/progress-ring.native";
import { Quote } from "../chat/quote.native";
import { Button } from "../ui/button.native";
import { AddFilesDrawer } from "./add-files-drawer.native";
import ComposerEditor, { type ComposerEditorRef, type EditorStatus, type EditorTrigger } from "./composer-editor.dom";
import type { ComposerMention, ComposerProps, ComposerSubmit } from "./composer.types";
import { splitFileNames } from "./file-names";
import { filterPickerItems, knownFiles } from "./filter";
import { useOnePress } from "./one-press";
import { Picker } from "./picker.native";
import type { PickerItem } from "./picker.types";

/** How long the DOM editor may take before the native fallback shows (M4: 8 s). */
const COMPOSER_FALLBACK_MS = 8000;

/** Editor colours for the painted theme (the DOM page cannot read Uniwind classes). */
function editorTheme(theme: string) {
  const c = theme === "dark" ? tokens.color.dark : tokens.color.light;
  return {
    foreground: c.foreground,
    muted: c.muted,
    mutedForeground: c.mutedForeground,
    secondary: c.secondary,
    secondaryForeground: c.secondaryForeground,
    border: c.border,
  };
}

/** Fallback mentions: `@Label` / `/Label` in plain text that match a picker row. */
function plainMentions(
  text: string,
  mentionItems: readonly PickerItem[],
  skillItems: readonly PickerItem[],
): ComposerMention[] {
  const out: ComposerMention[] = [];
  for (const [trigger, items] of [
    ["@", mentionItems],
    ["/", skillItems],
  ] as const) {
    for (const item of items) {
      if (item.file) continue;
      if (text.includes(`${trigger}${item.label}`)) out.push({ trigger, id: item.id, label: item.label });
    }
  }
  return out;
}

export function Composer({
  placeholder = "Message",
  state = "idle",
  onSubmit,
  onChange,
  onStop,
  sending,
  onCancelSend,
  clearKey,
  onAttachPress,
  attachments = [],
  onOpenAttachment,
  onRemoveAttachment,
  onRetryAttachment,
  quote,
  onRemoveQuote,
  mentionItems = [],
  skillItems = [],
  onEditLast,
  onMic,
  dictation,
  addText,
  onAdded,
  defaultValue,
  docked,
  viewport = "mobile",
  autoFocus = false,
  disabled = false,
  className,
}: ComposerProps) {
  const editor = React.useRef<ComposerEditorRef>(null);
  const [adding, setAdding] = React.useState(false);
  const [ready, setReady] = React.useState(false);
  const readyOnce = React.useRef(false);
  const [fallback, setFallback] = React.useState(false);
  // The page has drawn (its first height report): from then on its own placeholder shows.
  const [painted, setPainted] = React.useState(false);
  const [height, setHeight] = React.useState(40);
  const [status, setStatus] = React.useState<EditorStatus>({ empty: !defaultValue, multiline: false, inCode: false });
  const [suggest, setSuggest] = React.useState<{ trigger: EditorTrigger; query: string } | null>(null);
  const [text, setText] = React.useState(() =>
    // The fallback has no File Names, only text.
    splitFileNames(defaultValue ?? "")
      .map((part) => (typeof part === "string" ? part : part.name))
      .join(""),
  );

  React.useEffect(() => {
    if (ready) return;
    const timer = setTimeout(() => setFallback(true), COMPOSER_FALLBACK_MS);
    return () => clearTimeout(timer);
  }, [ready]);

  const onePress = useOnePress();
  const live = React.useRef({ onSubmit, onEditLast, onChange });
  live.current = { onSubmit, onEditLast, onChange };

  // Stable action props for the DOM component (they must be async).
  const actions = React.useMemo(
    () => ({
      // Once per mount: the DOM side guards per page, but the WebView may load the page again (seen in
      // dev on device), which would report ready a second time.
      onReady: async () => {
        if (readyOnce.current) return;
        readyOnce.current = true;
        setReady(true);
      },
      onHeight: async (h: number) => {
        setPainted(true);
        setHeight(h);
      },
      onStatus: async (s: EditorStatus) =>
        setStatus((prev) =>
          prev.empty === s.empty && prev.multiline === s.multiline && prev.inCode === s.inCode ? prev : s,
        ),
      onSuggest: async (s: { trigger: EditorTrigger; query: string } | null) => setSuggest(s),
      onSubmitPayload: async (payload: ComposerSubmit) =>
        live.current.onSubmit?.({
          markdown: payload.markdown,
          mentions: payload.mentions,
          ...(payload.kept ? { kept: true } : {}),
        }),
      onChange: async (markdown: string) => {
        onePress.edited();
        live.current.onChange?.(markdown);
      },
      onEditLast: async () => live.current.onEditLast?.(),
      onEscape: async () => removeQuote.current?.(),
    }),
    [onePress],
  );

  const { theme: scheme } = useUniwind();
  const theme = React.useMemo(() => editorTheme(scheme), [scheme]);
  const useFallback = fallback && !ready;
  const inserted = React.useRef(false);
  React.useEffect(() => {
    if (!addText) {
      inserted.current = false;
      return;
    }
    if (inserted.current || (!useFallback && (!ready || !editor.current))) return;
    inserted.current = true;
    if (useFallback) {
      const next = text ? text + " " + addText : addText;
      setText(next);
      live.current.onChange?.(next);
    } else editor.current?.appendText(addText);
    onAdded?.();
  }, [addText, onAdded, ready, useFallback, text]);
  const empty = useFallback ? text.trim() === "" : status.empty;
  const uploadsReady = attachments.every((a) => !a.state || a.state === "idle");
  const failed = attachments.some((a) => a.state === "error");
  const locked = sending !== undefined;
  const removeQuote = React.useRef(onRemoveQuote);
  removeQuote.current = quote && !locked ? onRemoveQuote : undefined;
  const canSend =
    (!dictation || dictation.state === "line") && !disabled && !failed && !locked && (!empty || attachments.length > 0);
  const running = state === "running";
  const multiline = useFallback ? text.includes("\n") || text.length > 40 : height > 44 || status.multiline;
  const expanded = attachments.length > 0 || quote !== undefined || multiline;

  const known = [...knownFiles(mentionItems)].join(" ");
  // The same array until the files change: it goes over the bridge.
  const fileIds = React.useMemo(() => known.split(" ").filter(Boolean), [known]);
  const items = suggest ? filterPickerItems(suggest.trigger === "@" ? mentionItems : skillItems, suggest.query) : [];

  const send = () => {
    if (!canSend) return;
    if (useFallback) {
      const typed = text.trim();
      const mentions = plainMentions(typed, mentionItems, skillItems);
      // A leading `/Skill Name` sends the slug, as the editor does (the server matches slugs only).
      const skill = mentions.find((m) => m.trigger === "/" && typed.startsWith(`/${m.label}`));
      const markdown = skill ? `/${skill.id}${typed.slice(skill.label.length + 1)}` : typed;
      if (!uploadsReady) {
        onSubmit?.({ markdown, mentions, kept: true });
        return;
      }
      onSubmit?.({ markdown, mentions });
      setText("");
      onChange?.("");
      return;
    }
    editor.current?.submit();
  };

  const cleared = React.useRef(clearKey);
  React.useEffect(() => {
    if (cleared.current === clearKey) return;
    cleared.current = clearKey;
    setText("");
    live.current.onChange?.("");
    editor.current?.clear();
  }, [clearKey]);

  const shownQuote = React.useRef(quote);
  React.useEffect(() => {
    if (shownQuote.current === quote) return;
    shownQuote.current = quote;
    if (quote) editor.current?.focus();
  }, [quote]);
  return (
    <View
      className={cn(
        "w-full flex-col gap-2 self-center",
        viewport === "mobile" ? "max-w-mobile-content" : "max-w-chat-column",
        className,
      )}
    >
      {docked}
      {dictation ? <VoiceLine voice={dictation} /> : null}
      {onAttachPress ? <AddFilesDrawer open={adding} onOpenChange={setAdding} onPick={onAttachPress} /> : null}
      {/* In flow above the pill, not `absolute bottom-full`: Android delivers no touches outside a
          parent's bounds, so a floating picker could be seen but not tapped. Docked at the bottom of
          the chat it still reads as a popover; the message list above just gets shorter. */}
      {suggest && !useFallback ? (
        <Picker items={items} activeIndex={0} onPick={(item) => editor.current?.pick(item.id, item.label)} />
      ) : null}
      <View className="relative">
        <View
          className={cn(
            "w-full flex-col gap-2 border border-input bg-background shadow-md",
            // Figma L2: a 48 px pill = 40 px editor + 3 px + 1 px border each side; 8 px when expanded (web p-2).
            expanded ? "rounded-surface p-2" : "rounded-control px-2 py-[3px]",
          )}
        >
          {quote ? (
            <Quote
              text={quote.text}
              authorName={quote.authorName}
              disabled={locked}
              onRemove={() => onRemoveQuote?.()}
            />
          ) : null}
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
          <View className={cn("flex-row gap-1", expanded ? "items-end" : "items-center")}>
            {running && locked ? (
              // The size of `+`, so the text keeps its width.
              <View className="size-8 items-center justify-center">
                <View className="relative">
                  <Button size="icon-sm" aria-label="Cancel send" onPress={onCancelSend} className="rounded-control">
                    <Icon as={X} size={12} className="text-primary-foreground" />
                  </Button>
                  <ProgressRing variant="button" value={sending.progress} label="Uploading files" />
                </View>
              </View>
            ) : (
              <Button
                variant="ghost"
                size="icon"
                aria-label="Add files"
                disabled={disabled || locked || !onAttachPress}
                onPress={() => setAdding(true)}
              >
                <Icon as={Plus} className="size-5" />
              </Button>
            )}
            {/* The DOM view does not size its parent on Android: in the chat shell the row squeezed it to
                the 32 px button height, so the wrapper carries the bridged 40–220 px height itself. */}
            <View className="min-w-0 flex-1 justify-center" style={useFallback ? undefined : { height }}>
              {useFallback ? (
                <TextInput
                  value={text}
                  onChangeText={(value) => {
                    onePress.edited();
                    setText(value);
                    onChange?.(value);
                  }}
                  placeholder={placeholder}
                  placeholderTextColor={theme.mutedForeground}
                  editable={!disabled && !locked}
                  autoFocus={autoFocus}
                  multiline
                  aria-label={placeholder}
                  className="max-h-[220px] min-h-10 px-1 py-2.5 font-sans text-sm text-foreground"
                />
              ) : (
                <ComposerEditor
                  ref={editor}
                  dom={{
                    style: { height, width: "100%" },
                    scrollEnabled: false,
                    containerStyle: { backgroundColor: "transparent" },
                    bounces: false,
                  }}
                  placeholder={placeholder}
                  defaultValue={defaultValue}
                  disabled={disabled}
                  autoFocus={autoFocus}
                  hasMentions={mentionItems.length > 0}
                  uploadsReady={uploadsReady}
                  hasFiles={attachments.length > 0}
                  uploadFailed={failed}
                  locked={locked}
                  hasSkills={skillItems.length > 0}
                  fileIds={fileIds}
                  theme={theme}
                  {...actions}
                />
              )}
              {!ready && !painted && !useFallback ? (
                <Text numberOfLines={1} className="absolute left-1 text-muted-foreground" pointerEvents="none">
                  {placeholder}
                </Text>
              ) : null}
            </View>
            {status.inCode && !useFallback ? (
              <Button
                variant="ghost"
                size="icon"
                aria-label="Exit code block"
                onPress={() => editor.current?.exitCodeBlock()}
              >
                <Icon as={SquareArrowOutUpRight} />
              </Button>
            ) : null}
            {/* Touch keyboards insert a newline on Enter, so while the Bot works a typed message gets Send
              (it steers); an empty Composer shows Stop. */}
            {running && !canSend ? (
              <Button
                size="icon-sm"
                aria-label="Stop"
                onPress={() => onePress.press("stop", () => onStop?.())}
                className="rounded-control"
              >
                <Icon as={Square} size={12} fill={COLOR.primaryForeground} className="text-primary-foreground" />
              </Button>
            ) : (
              <>
                {onMic ? (
                  <Button variant="ghost" size="icon" aria-label="Dictate" onPress={onMic}>
                    <Icon as={Mic} className="size-5" />
                  </Button>
                ) : null}
                <View className="relative">
                  <Button
                    size="icon-sm"
                    aria-label={locked ? "Cancel send" : "Send"}
                    disabled={!locked && !canSend}
                    onPress={() =>
                      locked ? onePress.press("cancel", () => onCancelSend?.()) : onePress.press("send", send)
                    }
                    className="rounded-control"
                  >
                    {locked ? (
                      <Icon as={Square} size={8} fill={COLOR.primaryForeground} className="text-primary-foreground" />
                    ) : (
                      <Icon as={ArrowUp} className="text-primary-foreground" />
                    )}
                  </Button>
                  {locked ? <ProgressRing variant="button" value={sending.progress} label="Uploading files" /> : null}
                </View>
              </>
            )}
          </View>
        </View>
      </View>
    </View>
  );
}

function VoiceLine({ voice }: { voice: NonNullable<ComposerProps["dictation"]> }) {
  const [elapsed, setElapsed] = React.useState(0);
  React.useEffect(() => {
    if (voice.state !== "recording") return;
    const tick = () => setElapsed(Math.floor((Date.now() - voice.startedAt) / 1000));
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [voice]);
  const clock = Math.floor(elapsed / 60) + ":" + String(elapsed % 60).padStart(2, "0");
  const label =
    voice.state === "line"
      ? voice.text
      : voice.state === "recording"
        ? "Recording · " + clock
        : voice.state === "writing"
          ? "Writing…"
          : voice.state === "saving"
            ? "Saving…"
            : "Starting…";
  return (
    <View className="gap-1">
      {voice.note && voice.state !== "line" ? (
        <Text className="text-xs text-muted-foreground">{voice.note}</Text>
      ) : null}
      <View className="flex-row items-center gap-2 rounded-control border border-input bg-background px-2">
        <Button size="icon" variant="ghost" aria-label="Discard recording" onPress={voice.onCancel}>
          <Icon as={X} className="size-5" />
        </Button>
        <Text className="flex-1 text-sm text-foreground">{label}</Text>
        {voice.state === "recording" ? (
          <Button size="icon" aria-label="Write words" onPress={voice.onDone}>
            <Icon as={Check} className="size-5 text-primary-foreground" />
          </Button>
        ) : null}
        {voice.state === "line" && voice.action ? (
          <Button variant="ghost" onPress={voice.action.onAction}>
            <Text className="text-sm text-foreground">{voice.action.label}</Text>
          </Button>
        ) : null}
      </View>
    </View>
  );
}
