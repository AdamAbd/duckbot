import { ApiError } from "@duckbot/data";
import { Box, Composer, ErrorCard, Text, ThreadCard } from "@duckbot/ui";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSendWith } from "../../app/send-with";
import { composerText } from "../chat/composer-text";
import { useOutbox, type Deliver, type OutboxItem } from "../chat/outbox";
import { useComposerDraft } from "../chat/use-composer-draft";

const PREVIEW = 200;

/** The server tells why it refused the message. All other failures are connection problems. */
function reason(error: unknown): string {
  return error instanceof ApiError && error.status < 500 ? error.message : "Check your connection and try again.";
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
        <UnsentCard key={item.key} text={item.text} onDiscard={() => outbox.remove(item.key)} />
      ))}
      {label ? <Text className="text-center text-sm text-muted-foreground">{label}</Text> : null}
    </Box>
  );
}

/**
 * Composer of a Group, a Channel, or a Thread. A failed message returns to the Composer with
 * `Retry`. If the User already typed a newer text, that text stays, and the failed message shows
 * above the Composer.
 */
export function SurfaceComposer({
  draftKey,
  placeholder,
  deliver,
}: {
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
    returned: draft.initialValue ? null : (failed[0] ?? null),
  }));
  const slotRef = useRef(slot);
  // The returned text before the last change of `slot`.
  const lastReturned = useRef<OutboxItem | null>(null);
  // The returned message that the User edited: the same text again gets its key back.
  const edited = useRef<OutboxItem | null>(null);
  const { getCurrent } = draft;

  const show = useCallback((returned: OutboxItem | null, remount: boolean) => {
    lastReturned.current = slotRef.current.returned;
    slotRef.current = { mount: slotRef.current.mount + (remount ? 1 : 0), returned };
    setSlot(slotRef.current);
  }, []);

  useEffect(
    () =>
      outbox.onFailed((item) => {
        if (slotRef.current.returned === null && getCurrent() === "") show(item, true);
      }),
    [outbox, getCurrent, show],
  );

  const onChange = (markdown: string) => {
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

  const onSubmit = (markdown: string) => {
    const text = composerText(markdown);
    if (!text) return;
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

  return (
    <Composer
      key={slot.mount}
      placeholder={placeholder}
      state="idle"
      sendWith={sendWith}
      defaultValue={(slot.returned?.markdown ?? getCurrent()) || undefined}
      onChange={onChange}
      onSubmit={(message) => onSubmit(message.markdown)}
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
                  text={item.text.length > PREVIEW ? `${item.text.slice(0, PREVIEW)}…` : item.text}
                  description={reason(item.error)}
                  onDiscard={() => outbox.remove(item.key)}
                  onRetry={() => retry(item)}
                />
              ),
            )}
          </Box>
        ) : undefined
      }
    />
  );
}
