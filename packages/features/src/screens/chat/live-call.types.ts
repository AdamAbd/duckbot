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
