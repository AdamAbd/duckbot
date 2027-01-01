import type { DuckCharacter } from "../../lib/types";

export interface ChatDividerProps {
  /** `system`: something happened nobody said (muted). `new`: first unread message after the User was away. */
  kind?: "system" | "new";
  /** Default for `new`: `New since you left`. */
  label?: string;
  className?: string;
}

export interface RepliesDividerProps {
  /** For example `2 replies`. */
  label: string;
  className?: string;
}

export interface ReplySummaryProps {
  /** Align the summary with the bubble beside the Bot avatar. */
  botOpening?: boolean;
  characters: readonly DuckCharacter[];
  /** For example `2 replies`. */
  replies: string;
  /** For example `Last reply 10:40`. */
  lastReply: string;
  onOpen?: () => void;
}

export interface ConnectionNoticeProps {
  /** Default: `Connection lost. Reconnecting…`. Show only after a short delay (chat.md). */
  label?: string;
  className?: string;
}

export interface JumpButtonProps {
  label?: string;
  onJump?: () => void;
  className?: string;
}

export interface SourceChip {
  id: string;
  label: string;
  /** `web` shows `globe`, `doc` shows `file-text`. */
  kind: "web" | "doc";
  href?: string;
}

export interface SourcesProps {
  sources: readonly SourceChip[];
  /** Show up to this many chips, then `+N`. Figma: 3. */
  max?: number;
  onOpen?: (source: SourceChip) => void;
  className?: string;
}

export interface SuggestionChipsProps {
  /** At most three (exception 3). More are cut. */
  suggestions: readonly string[];
  onPick?: (suggestion: string) => void;
  className?: string;
}

export interface GroupBarProps {
  characters: readonly DuckCharacter[];
  /** For example `You, Chief of Staff (lead), Research Bot, Code Bot`. */
  members: string;
  /** For example `Round 2 of 6`. */
  round?: string;
  className?: string;
}
