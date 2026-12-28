import { ApiError, useApiClient, type ChatFilePlace } from "@duckbot/data";
import { splitChatFiles } from "@duckbot/domain";
import {
  Box,
  Composer,
  ErrorCard,
  FileDropOverlay,
  splitFileNames,
  Text,
  ThreadCard,
  toast,
  type ComposerSubmit,
} from "@duckbot/ui";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSendWith } from "../../app/send-with";
import { composerText } from "../chat/composer-text";
import { ChatFilePreview, draftPreview, filePickerItem, type PreviewFile } from "../chat/file-tiles";
import { useOutbox, type Deliver, type OutboxItem } from "../chat/outbox";
import { useChatFiles } from "../chat/use-chat-files";
import { useComposerDraft } from "../chat/use-composer-draft";
import { useFileDrop } from "../chat/use-file-drop";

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

/** An archived conversation takes no message, but a failed text stays readable. */
export function ArchivedComposer({ draftKey, label }: { draftKey: string; label?: string }) {
  const { outbox, items } = useOutbox(draftKey);
  const failed = items.filter((i) => i.status === "failed");
  if (!label && failed.length === 0) return null;
  return (
    <Box className="flex w-full max-w-chat-column flex-col gap-2">
      {failed.map((item) => (
        <UnsentCard key={item.key} text={messageLine(item)} onDiscard={() => outbox.remove(item.key)} />
      ))}
      {label ? <Text className="text-center text-sm text-muted-foreground">{label}</Text> : null}
    </Box>
  );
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
  deliver,
}: {
  /** The Group or the Channel that gets the files. */
  place: ChatFilePlace;
  draftKey: string;
  placeholder: string;
  deliver: Deliver;
}) {
  const draft = useComposerDraft(draftKey);
  const sendWith = useSendWith();
  const { outbox, items } = useOutbox(draftKey);
  const failed = items.filter((i) => i.status === "failed");
  // The failed message whose text is in the Composer now. A new `mount` puts another text there.
  const [slot, setSlot] = useState<Slot>(() => ({
    mount: 0,
    returned: draft.initialValue ? null : (failed.find((i) => !hasFiles(i)) ?? null),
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
  const post = (text: string, markdown: string) => {
    const { returned } = slotRef.current;
    const before = returned ?? edited.current;
    draft.clear();
    if (returned) {
      outbox.remove(returned.key);
      show(null, false);
    }
    edited.current = null;
    // The same text again, also after an edit and its undo, keeps the key: it can be saved already.
    outbox.send({ markdown, text, ...(before?.text === text ? { key: before.key } : {}) }, deliver);
  };
  const uploads = useChatFiles(place, { draftKey, onSend: ({ text }) => post(text, text), sendsAfterLeave: true });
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
        if (hasFiles(item) || !noFiles.current) return;
        if (slotRef.current.returned === null && getCurrent() === "") show(item, true);
      }),
    [outbox, getCurrent, show],
  );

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
    // An edited text is a new message, and the draft keeps it.
    edited.current = returned;
    outbox.remove(returned.key);
    show(null, false);
  };

  const retry = (item: OutboxItem) => {
    if (item.key === slotRef.current.returned?.key) show(null, true);
    outbox.retry(item.key, deliver);
  };

  const discard = (item: OutboxItem) => {
    outbox.remove(item.key);
    // Without an answer, the message can be saved with these files.
    if (!(item.error instanceof ApiError) || item.error.status >= 500) return;
    for (const { id } of splitChatFiles(item.text).files) api.removeChatFile(place, id).catch(() => {});
  };

  const onSubmit = ({ markdown, kept }: ComposerSubmit) => {
    const text = composerText(markdown);
    if (uploads.uploads.length === 0) {
      if (text) post(text, markdown);
      return;
    }
    if (kept) {
      // The text stays in the Composer, also after a reload or on another page.
      draft.onChange(markdown);
      draft.flush();
    }
    uploads.send({ text, ...(kept ? { kept } : {}) });
  };

  return (
    <Box ref={area} className="flex w-full flex-row justify-center">
      <Composer
        key={slot.mount}
        placeholder={placeholder}
        state="idle"
        sendWith={sendWith}
        defaultValue={(slot.returned?.markdown ?? getCurrent()) || undefined}
        onChange={onChange}
        onSubmit={onSubmit}
        sending={uploads.sending ? { progress: uploads.progress } : undefined}
        onCancelSend={uploads.cancel}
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
          failed.length > 0 ? (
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
          ) : undefined
        }
      />
      {dragging ? <FileDropOverlay /> : null}
      {preview ? (
        <ChatFilePreview key={preview.id} place={place} file={preview} onClose={() => setPreview(null)} />
      ) : null}
    </Box>
  );
}
