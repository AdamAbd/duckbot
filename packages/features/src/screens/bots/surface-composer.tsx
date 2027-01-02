import { ApiError, useApiClient, usePlatform, type ApiClient, type ChatFilePlace } from "@duckbot/data";
import { splitChatFiles, type SurfaceQuote } from "@duckbot/domain";
import {
  Box,
  Composer,
  ChatMessage,
  ChatMessageFooter,
  ChatTurn,
  ErrorCard,
  FileDropOverlay,
  splitFileNames,
  Text,
  ThreadCard,
  toast,
  type ComposerSubmit,
} from "@duckbot/ui";
import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref } from "react";
import { useNavigation } from "../../navigation";
import { useSendWith } from "../../app/send-with";
import { composerText } from "../chat/composer-text";
import { ChatFilePreview, draftPreview, filePickerItem, type PreviewFile } from "../chat/file-tiles";
import { sameMessage, useOutbox, type Deliver, type OutboxItem } from "../chat/outbox";
import { useQuoteDraft } from "../chat/quote-draft";
import { useChatFiles } from "../chat/use-chat-files";
import { useComposerDraft } from "../chat/use-composer-draft";
import { isRecording, useDictation } from "../chat/use-dictation";
import { useFileDrop } from "../chat/use-file-drop";
import { useSpeechPlayer } from "../chat/use-read-aloud";

const PREVIEW = 200;
const short = (text: string) => (text.length > PREVIEW ? `${text.slice(0, PREVIEW)}…` : text);

/** The server tells why it refused the message. All other failures are connection problems. */
function reason(error: unknown): string {
  return error instanceof ApiError && error.status < 500 ? error.message : "Check your connection and try again.";
}

const hasFiles = (item: OutboxItem) => splitChatFiles(item.text).files.length > 0;

/** What the card of a failed message shows: its text, else the names of its files. */
function messageLine(item: OutboxItem): string {
  const { text, files } = splitChatFiles(item.text);
  return text || files.map((f) => f.name).join(", ");
}

const NO_BOTS: readonly string[] = [];

interface Slot {
  mount: number;
  returned: OutboxItem | null;
}

function UnsentCard({
  text,
  description,
  onDiscard,
  onRetry,
}: {
  text: string;
  description?: string;
  onDiscard: () => void;
  onRetry?: () => void;
}) {
  return (
    <ThreadCard
      meta="Could not send your message"
      title={text}
      description={description}
      secondaryAction={{ label: "Discard", onAction: onDiscard }}
      primaryAction={onRetry ? { label: "Retry", onAction: onRetry } : undefined}
    />
  );
}

/** The User discards a message. Without an answer, the server can have the message with these files. */
export function removeRefusedFiles(api: Pick<ApiClient, "removeChatFile">, place: ChatFilePlace, item: OutboxItem) {
  if (!(item.error instanceof ApiError) || item.error.status >= 500) return;
  for (const { id } of splitChatFiles(item.text).files) api.removeChatFile(place, id).catch(() => {});
}

/** Failed messages of a chat, above its Composer. */
export function UnsentMessages({
  items,
  onDiscard,
  onRetry,
}: {
  items: readonly OutboxItem[];
  onDiscard: (item: OutboxItem) => void;
  onRetry: (item: OutboxItem) => void;
}) {
  return (
    <Box role="alert" className="flex w-full flex-col gap-2">
      {items.map((item) => (
        <UnsentCard
          key={item.key}
          text={short(messageLine(item))}
          description={reason(item.error)}
          onDiscard={() => onDiscard(item)}
          onRetry={() => onRetry(item)}
        />
      ))}
    </Box>
  );
}

/** An archived conversation takes no message, but a failed text stays readable. */
export function ArchivedComposer({ draftKey, label }: { draftKey: string; label?: string }) {
  const { outbox, items } = useOutbox(draftKey);
  const failed = items.filter((i) => i.status === "failed");
  const player = useSpeechPlayer(draftKey);
  if (!label && failed.length === 0 && !player) return null;
  return (
    <Box className="flex w-full max-w-chat-column flex-col gap-2">
      {failed.map((item) => (
        <UnsentCard key={item.key} text={messageLine(item)} onDiscard={() => outbox.remove(item.key)} />
      ))}
      {player}
      {label ? <Text className="text-center text-sm text-muted-foreground">{label}</Text> : null}
    </Box>
  );
}

export interface SurfaceComposerHandle {
  /** Puts the Quote above the text. */
  reply(quote: SurfaceQuote): void;
}

/**
 * Composer of a Group, a Channel, or a Thread. A failed message returns to the Composer with
 * `Retry`. If the User already typed a newer text, that text stays, and the failed message shows
 * above the Composer. A failed message with files always shows there: its files are in storage, so
 * `Retry` sends the same message again.
 */
export function SurfaceComposer({
  place,
  draftKey,
  placeholder,
  voiceBots = NO_BOTS,
  deliver,
  authorOf,
  handleRef,
  confirmed,
}: {
  confirmed?: readonly (string | undefined)[] | undefined;
  /** The Group or the Channel that gets the files. */
  place: ChatFilePlace;
  draftKey: string;
  placeholder: string;
  /** Speak to type: the Bots whose Transcription Model can write the words, best first (`useDictation`). */
  voiceBots?: readonly string[];
  deliver: Deliver;
  /** The name in front of a Quote. */
  authorOf?: ((quote: SurfaceQuote) => string) | undefined;
  handleRef?: Ref<SurfaceComposerHandle> | undefined;
}) {
  const { showKeyboard } = usePlatform();
  const draft = useComposerDraft(draftKey, useNavigation().focused);
  const [draftQuote, setDraftQuote] = useQuoteDraft(draftKey);
  const draftQuoteRef = useRef(draftQuote);
  const dictation = useDictation(draftKey, voiceBots);
  // The spoken words must not go into a failed message that returns to the Composer.
  const speaking = useRef(false);
  speaking.current = dictation.dictation !== undefined || dictation.addText !== undefined;
  const player = useSpeechPlayer(draftKey, isRecording(dictation.dictation));
  const sendWith = useSendWith();
  const { outbox, items } = useOutbox(draftKey);
  const failed = items.filter((i) => i.status === "failed");
  const outgoing = items.filter((i) => i.status !== "failed" && !confirmed?.includes(i.key));
  const track = confirmed !== undefined;
  useEffect(() => (track ? outbox.showUntilConfirmed() : undefined), [outbox, track]);
  // The failed message whose text is in the Composer now. A new `mount` puts another text there.
  const [slot, setSlot] = useState<Slot>(() => ({
    mount: 0,
    returned: draft.initialValue || draftQuote ? null : (failed.find((i) => !hasFiles(i)) ?? null),
  }));
  const slotRef = useRef(slot);
  // The returned text before the last change of `slot`.
  const lastReturned = useRef<OutboxItem | null>(null);
  // The returned message that the User edited: the same text again gets its key back.
  const edited = useRef<OutboxItem | null>(null);
  const { getCurrent } = draft;
  const api = useApiClient();
  const area = useRef<HTMLDivElement>(null);
  const [preview, setPreview] = useState<PreviewFile | null>(null);
  /** The message has its files in the text now. */
  const post = (text: string, markdown: string, quote: SurfaceQuote | undefined) => {
    const { returned } = slotRef.current;
    const before = returned ?? edited.current;
    draft.clear();
    setQuote(undefined);
    if (returned) {
      outbox.remove(returned.key);
      show(null, false);
    }
    edited.current = null;
    // The same message again, also after an edit and its undo, keeps the key: it can be saved already.
    const message = { markdown, text, quote };
    outbox.send({ ...message, ...(before && sameMessage(before, message) ? { key: before.key } : {}) }, deliver);
  };
  const uploads = useChatFiles(place, {
    draftKey,
    onSend: ({ text, quote }) => post(text, text, quote),
    sendsAfterLeave: true,
  });
  /** A returned message has its own Quote. */
  const quote = slot.returned ? slot.returned.quote : draftQuote;
  const authorName = quote && authorOf?.(quote);
  // A new object gives the focus to the editor.
  const shownQuote = useMemo(() => quote && { text: quote.text, authorName }, [quote, authorName]);
  const setQuote = (next: SurfaceQuote | undefined) => {
    draftQuoteRef.current = next;
    setDraftQuote(next);
  };
  /** The returned message changed, so it is a new message now, and the draft keeps it. */
  const leaveReturned = (returned: OutboxItem) => {
    edited.current = returned;
    outbox.remove(returned.key);
    show(null, false);
  };
  const changeQuote = (next: SurfaceQuote | undefined) => {
    uploads.touch();
    const { returned } = slotRef.current;
    if (returned) {
      draft.onChange(returned.markdown);
      leaveReturned(returned);
    }
    setQuote(next);
  };
  useImperativeHandle(handleRef, () => ({
    reply: (next) => {
      if (uploads.sending)
        toast.error("Couldn't reply", { description: "Your message waits for its files. Cancel it first." });
      else changeQuote(next);
    },
  }));
  const addFiles = (files: File[]) => {
    if (uploads.sending)
      toast.error("Files weren't added", {
        description: "Your message waits for its files. Cancel it to add more.",
      });
    else uploads.attach(files);
  };
  const dragging = useFileDrop(area, { locked: uploads.sending, onDrop: addFiles });
  const noFiles = useRef(true);
  noFiles.current = uploads.uploads.length === 0;
  const { endUndo } = uploads;
  useEffect(() => endUndo(), [endUndo, slot.mount]);

  const show = useCallback((returned: OutboxItem | null, remount: boolean) => {
    lastReturned.current = slotRef.current.returned;
    slotRef.current = { mount: slotRef.current.mount + (remount ? 1 : 0), returned };
    setSlot(slotRef.current);
  }, []);

  useEffect(
    () =>
      outbox.onFailed((item) => {
        if (hasFiles(item) || !noFiles.current || speaking.current) return;
        if (slotRef.current.returned === null && getCurrent() === "" && !draftQuoteRef.current) show(item, true);
      }),
    [outbox, getCurrent, show],
  );

  useEffect(() => {
    for (const item of items) {
      if (!confirmed?.includes(item.key)) continue;
      if (item.key === slotRef.current.returned?.key) show(null, true);
      outbox.remove(item.key);
    }
  }, [confirmed, items, outbox, show]);

  const onChange = (markdown: string) => {
    uploads.touch();
    const { mount, returned } = slotRef.current;
    const text = composerText(markdown);
    if (slot.mount !== mount) {
      // The native editor reports late. Its newer text wins over the failed text that replaced it.
      if (!text || text === lastReturned.current?.text) return;
      draft.onChange(markdown);
      show(null, true);
      return;
    }
    // The editor also reports its first text after a mount: that is not an edit.
    if (returned && text === returned.text) return;
    draft.onChange(markdown);
    if (!returned) return;
    leaveReturned(returned);
    setQuote(returned.quote);
  };

  const retry = (item: OutboxItem) => {
    if (item.key === slotRef.current.returned?.key) show(null, true);
    outbox.retry(item.key, deliver);
  };

  const discard = (item: OutboxItem) => {
    outbox.remove(item.key);
    removeRefusedFiles(api, place, item);
  };

  const onSubmit = ({ markdown, kept }: ComposerSubmit) => {
    const text = composerText(markdown);
    if (uploads.uploads.length === 0) {
      if (text) post(text, markdown, quote);
      return;
    }
    if (kept) {
      // The text stays in the Composer, also after a reload or on another page.
      draft.onChange(markdown);
      draft.flush();
      setQuote(quote);
    }
    uploads.send({ text, quote, ...(kept ? { kept } : {}) });
  };

  return (
    <Box ref={area} className="flex w-full flex-row justify-center">
      <Composer
        key={`${slot.mount}-${draft.revision}`}
        placeholder={placeholder}
        state="idle"
        sendWith={sendWith}
        defaultValue={(slot.returned?.markdown ?? getCurrent()) || undefined}
        onChange={onChange}
        onSubmit={onSubmit}
        sending={uploads.sending ? { progress: uploads.progress } : undefined}
        onCancelSend={uploads.cancel}
        showKeyboard={showKeyboard}
        quote={shownQuote}
        onRemoveQuote={() => changeQuote(undefined)}
        clearKey={uploads.clears}
        mentionItems={uploads.uploads.map(draftPreview).map(filePickerItem)}
        attachments={uploads.files}
        onAttach={addFiles}
        onAttachPress={uploads.pick}
        onOpenAttachment={(id) => {
          const upload = uploads.uploads.find((u) => u.id === id);
          if (upload) setPreview(draftPreview(upload));
        }}
        onRetryAttachment={uploads.retry}
        onRemoveAttachment={(id) =>
          uploads.remove(
            id,
            splitFileNames(getCurrent()).some((part) => typeof part !== "string" && part.id === id),
          )
        }
        docked={
          outgoing.length > 0 || failed.length > 0 || player ? (
            <Box className="flex w-full flex-col gap-2">
              {outgoing.map((item) => (
                <Box key={item.key} role="status">
                  <ChatTurn>
                    <ChatMessage sender="user" text={short(messageLine(item))} />
                    {item.status === "sending" ? <ChatMessageFooter type="waiting" status="Sending…" /> : null}
                  </ChatTurn>
                </Box>
              ))}
              {failed.length > 0 ? (
                <Box role="alert" className="flex w-full flex-col gap-2">
                  {failed.map((item) =>
                    item.key === slot.returned?.key ? (
                      <ErrorCard
                        key={item.key}
                        title="Could not send your message"
                        description={reason(item.error)}
                        retryLabel="Retry"
                        onRetry={() => retry(item)}
                      />
                    ) : (
                      <UnsentCard
                        key={item.key}
                        text={short(messageLine(item))}
                        description={reason(item.error)}
                        onDiscard={() => discard(item)}
                        onRetry={() => retry(item)}
                      />
                    ),
                  )}
                </Box>
              ) : null}
              {player}
            </Box>
          ) : undefined
        }
        {...dictation}
        onMic={uploads.sending ? undefined : dictation.onMic}
      />
      {dragging ? <FileDropOverlay /> : null}
      {preview ? (
        <ChatFilePreview key={preview.id} place={place} file={preview} onClose={() => setPreview(null)} />
      ) : null}
    </Box>
  );
}
