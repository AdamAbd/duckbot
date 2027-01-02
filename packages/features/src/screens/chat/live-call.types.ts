import type { SavedCall } from "@duckbot/domain";
import type { DuckCharacter } from "@duckbot/ui";

export type LiveCallCloseReason = "interrupted" | "blocked" | "failed" | "ended";

export interface LiveCallProps {
  bot: string;
  name: string;
  character: DuckCharacter;
  voice: string;
  renderApproval?: (id: string) => { card: import("react").ReactNode; inView: boolean } | null;
  onConnected?: () => void;
  onClose: (reason?: LiveCallCloseReason) => void;
}

export interface LiveCallCardProps {
  bot: string;
  call: SavedCall;
  text: string;
}
