import type { SavedCall } from "@duckbot/domain";
import type { DuckCharacter } from "@duckbot/ui";

export type LiveCallCloseReason = "blocked" | "failed" | "ended";

export interface LiveCallProps {
  bot: string;
  name: string;
  character: DuckCharacter;
  voice: string;
  onConnected?: () => void;
  onClose: (reason?: LiveCallCloseReason) => void;
}

export interface LiveCallCardProps {
  bot: string;
  call: SavedCall;
  text: string;
}
