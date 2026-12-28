import { fileNameParts, type SentChatFile } from "@duckbot/domain";
import {
  copyMarkdown,
  copyRichText,
  copyText,
  escapeMarkdown,
  toast,
  type MessageAction,
  type ReactionPicker,
} from "@duckbot/ui";

function tell(copied: Promise<boolean>) {
  void copied.then((ok) => (ok ? toast("Copied") : toast.error("Couldn't copy. Try again.")));
}

/** Copies the words between the two ends of a selection. A selection can cover more messages, so it needs no message. */
export const copySelection: MessageAction = {
  id: "copy",
  label: "Copy",
  places: ["selection"],
  onAction: (part) => {
    if (part) tell(copyRichText(part));
  },
};

/** The only action of an email card. It copies plain text, because Markdown in an email must not become a link or a picture. */
export function emailActions(text: string): MessageAction[] {
  return [{ id: "copy", label: "Copy", places: ["bar", "touch"], shortcut: "c", onAction: () => tell(copyText(text)) }];
}

/** What `messageActions` needs to copy a message of the User. Without text, that is the names of its files. */
export function userMessageText(text: string, files: readonly SentChatFile[]) {
  return {
    text: text || files.map((f) => f.name).join(", "),
    source: files.some((f) => f.at)
      ? fileNameParts(text, files)
          .map((part) => (typeof part === "string" ? part : escapeMarkdown(part.name)))
          .join("")
      : undefined,
    onlyFiles: !text,
  };
}

/**
 * The one list of actions of a message, except an email card. The bar, the More menu and the mobile menu read it, in this order.
 * Add a new action here, and its icon in `message-actions.web.tsx` and `message-actions.native.tsx` of `@duckbot/ui`.
 */
export function messageActions({
  react,
  onReply,
  text,
  source,
  onlyFiles = false,
  onReadAloud,
  onEdit,
  steps,
  onRetry,
}: {
  /** Not for a message that the server does not have yet. */
  react?: ReactionPicker | undefined;
  /** `words`: the User selected them in the message. Not for a message that the server does not have yet. */
  onReply?: ((words?: string) => void) | undefined;
  /** The full message as Markdown. Leave it out while the reply streams. */
  text?: string | undefined;
  /** The Markdown for rich text, if it is not `text`. In it, the file names cannot become Markdown. */
  source?: string | undefined;
  /** The text is the file names, because the message has no words. It has no paragraph to copy or select. */
  onlyFiles?: boolean;
  /** Only for a saved Bot reply, when its Bot has a Speech Model (`useReadAloud`). */
  onReadAloud?: (() => void) | undefined;
  /** Only for the last message of the User. */
  onEdit?: (() => void) | undefined;
  /** Only for a reply with hidden steps (`stepsOf` in `thread-model.ts`). */
  steps?: { shown: boolean; onToggle: () => void } | undefined;
  /** Only for the last Bot reply. */
  onRetry?: (() => void) | undefined;
}): MessageAction[] {
  return [
    ...(react
      ? ([{ id: "react", label: "React", places: ["bar"], shortcut: "e", picker: react }] satisfies MessageAction[])
      : []),
    ...(onReply
      ? ([
          {
            id: "reply",
            label: "Reply",
            places: ["bar", "touch", "selection"],
            shortcut: "r",
            movesFocus: true,
            onAction: (part) => onReply(part?.text),
          },
        ] satisfies MessageAction[])
      : []),
    ...(text
      ? ([
          {
            id: "copy",
            label: "Copy",
            places: ["bar", "touch", "selection"],
            shortcut: "c",
            onAction: (part) =>
              tell(part ? copyRichText(part) : source ? copyMarkdown(text, source) : copyMarkdown(text)),
          },
        ] satisfies MessageAction[])
      : []),
    ...(text && !onlyFiles
      ? ([
          {
            id: "copy-part",
            label: "Copy this part",
            places: ["more"],
            onAction: (part) => part && tell(copyRichText(part)),
          },
          { id: "select-text", label: "Select text", places: ["touch"] },
        ] satisfies MessageAction[])
      : []),
    ...(onReadAloud
      ? ([
          { id: "read-aloud", label: "Read aloud", places: ["more", "touch"], onAction: () => onReadAloud() },
        ] satisfies MessageAction[])
      : []),
    ...(onEdit
      ? ([
          { id: "edit", label: "Edit", places: ["more", "touch"], movesFocus: true, onAction: () => onEdit() },
        ] satisfies MessageAction[])
      : []),
    ...(steps
      ? ([
          {
            id: "steps",
            label: steps.shown ? "Hide steps" : "Show steps",
            places: ["more", "touch"],
            onAction: () => steps.onToggle(),
          },
        ] satisfies MessageAction[])
      : []),
    ...(onRetry
      ? ([
          { id: "retry", label: "Retry", places: ["more", "touch"], onAction: () => onRetry() },
        ] satisfies MessageAction[])
      : []),
  ];
}
