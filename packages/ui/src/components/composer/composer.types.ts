import type { ReactNode } from "react";
import type { Viewport } from "../../lib/types";
import type { ChatAttachmentData } from "../chat/model";
import type { PickerItem } from "./picker.types";

export type AttachSource = "photos" | "camera" | "files";

export interface ComposerMention {
  /** `@` for Bots and Apps, `/` for Skills. */
  trigger: "@" | "/";
  id: string;
  label: string;
}

export interface ComposerSubmit {
  /** Message as Markdown. Mentions serialize as plain `@Label` / `/Label`, and File Names as `fileNameToken()`. */
  markdown: string;
  /** Without File Names. */
  mentions: ComposerMention[];
  /** Files are not ready, so the Composer still shows the text. Change `clearKey` to empty it. */
  kept?: boolean;
}

/** `mod-enter`: `⌘ Enter` on macOS, `Ctrl Enter` on Windows and Linux. */
export type SendWith = "enter" | "mod-enter";

/**
 * Web and Desktop: the line that replaces the Composer while the User speaks. The text of the Composer stays.
 * `line`: something that the User must read, with one action at most. It shows above the Composer.
 */
export type ComposerDictation = {
  /** Which vendor gets the audio. A small line above. */
  note?: string | undefined;
  /** `×` */
  onCancel: () => void;
} & (
  | { state: "starting" | "saving" | "writing" }
  | {
      state: "recording";
      startedAt: number;
      /** How loud the microphone is now, from 0 to 1. */
      level: () => number;
      /** `✓` */
      onDone: () => void;
    }
  | {
      state: "line";
      icon: "alert" | "microphone";
      text: string;
      action?: { label: string; onAction: () => void } | undefined;
    }
);

export interface ComposerProps {
  /** Situational: `Message Chief of Staff`, `Add to this while it works`, `Type your answer`, `Edit your message`. */
  placeholder?: string;
  /** `running`: the round Stop button replaces Send; typing steers the current turn. */
  state?: "idle" | "running";
  /** The key that sends. Default: `enter`. Mobile ignores it: its Enter always adds a new line. */
  sendWith?: SendWith;
  onSubmit?: (message: ComposerSubmit) => void;
  /** Fires on every edit with the current Markdown (empty string when cleared). */
  onChange?: (markdown: string) => void;
  onStop?: () => void;
  /**
   * A message waits for its files (`attachments`). Send becomes a stop button with a progress ring, and
   * the text and the files stay as they are. `progress`: whole percent, if it is known.
   */
  sending?: { progress?: number };
  onCancelSend?: () => void;
  /** A new value empties the Composer: a message with `kept` went out. */
  clearKey?: number;
  /** `+` button and pasted images. */
  onAttach?: (files: File[]) => void;
  /** Web: `+` is off. Pasted files still go to `onAttach`, which tells the User why it takes no files. */
  attachOff?: boolean;
  /**
   * Mobile: the User selected `Photos`, `Camera` or `Files` in the drawer of the `+` button. React Native
   * has no `File`, so the app opens its own picker and passes the result back through `attachments`.
   * Web ignores it.
   */
  onAttachPress?: (from: AttachSource) => void;
  attachments?: readonly ChatAttachmentData[];
  /** What the message replies to. A new object gives the focus to the editor. */
  quote?: { text: string; authorName?: string | undefined } | undefined;
  /** `×` or Esc. The text stays. */
  onRemoveQuote?: () => void;
  showKeyboard?: (() => void) | undefined;
  onOpenAttachment?: (id: string) => void;
  onRetryAttachment?: (id: string) => void;
  onRemoveAttachment?: (id: string) => void;
  /**
   * `@` picker rows: the files of this message (`file`), then Bots and Apps. The text can have the name of a file
   * only while its row is here. When the row goes away, the name does too, and it returns with the row. Empty: `@` types a plain character. */
  mentionItems?: readonly PickerItem[];
  /** Load the list when the User types its trigger. */
  onPickerOpen?: (trigger: "@" | "/") => void;
  /** `/` picker rows (Skills). */
  skillItems?: readonly PickerItem[];
  /** `↑` in an empty Composer edits the last User message. */
  onEditLast?: () => void;
  /** Replaces Send only in an empty Composer on web and Desktop. */
  onCall?: (() => void) | undefined;
  /** Shows the microphone button. */
  onMic?: (() => void) | undefined;
  /** Web and Desktop. Mobile ignores it. */
  dictation?: ComposerDictation | undefined;
  /** Web and Desktop: words to add at the end of the text. `onAdded` runs when the Composer has them. */
  addText?: string | undefined;
  onAdded?: () => void;
  /** Markdown to start with (for example the last message while editing). Remount with `key` to reset. */
  defaultValue?: string;
  /** Docked item 8 px above the Composer (Docked Question, Docked Approval, Connection Notice). */
  docked?: ReactNode;
  viewport?: Viewport;
  autoFocus?: boolean;
  disabled?: boolean;
  /** Send is not ready yet. On web, Enter waits and sends when it is, unless the User edits the text. */
  sendDisabled?: boolean;
  className?: string;
}
