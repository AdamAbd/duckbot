import type { ReactNode } from "react";
import type { Viewport } from "../../lib/types";
import type { ChatAttachmentData } from "../chat/model";
import type { PickerItem } from "./picker.types";

export interface ComposerMention {
  /** `@` for Bots and Apps, `/` for Skills. */
  trigger: "@" | "/";
  id: string;
  label: string;
}

export interface ComposerSubmit {
  /** Message as Markdown. Mentions serialize as plain `@Label` / `/Label`. */
  markdown: string;
  mentions: ComposerMention[];
}

export interface ComposerProps {
  /** Situational: `Message Chief of Staff`, `Add to this while it works`, `Type your answer`, `Edit your message`. */
  placeholder?: string;
  /** `running`: the round Stop button replaces Send; typing steers the current turn. */
  state?: "idle" | "running";
  onSubmit?: (message: ComposerSubmit) => void;
  /** Fires on every edit with the current Markdown (empty string when cleared). */
  onChange?: (markdown: string) => void;
  onStop?: () => void;
  /** `+` button and pasted images. */
  onAttach?: (files: File[]) => void;
  /**
   * Mobile: the `+` button. React Native has no `File`, so the app opens its own picker
   * (for example expo-document-picker) and passes the result back through `attachments`.
   * Web ignores it.
   */
  onAttachPress?: () => void;
  attachments?: readonly ChatAttachmentData[];
  onRetryAttachment?: (id: string) => void;
  onRemoveAttachment?: (id: string) => void;
  /** `@` picker rows (Bots and Apps). Empty: `@` types a plain character. */
  mentionItems?: readonly PickerItem[];
  /** `/` picker rows (Skills). */
  skillItems?: readonly PickerItem[];
  /** `↑` in an empty Composer edits the last User message. */
  onEditLast?: () => void;
  onMic?: () => void;
  /** Markdown to start with (for example the last message while editing). Remount with `key` to reset. */
  defaultValue?: string;
  /** Docked item 8 px above the Composer (Docked Question, Docked Approval, Connection Notice). */
  docked?: ReactNode;
  viewport?: Viewport;
  autoFocus?: boolean;
  disabled?: boolean;
  className?: string;
}
