import type { DuckCharacter } from "@duckbot/ui";

export interface LiveCallProps {
  bot: string;
  name: string;
  character: DuckCharacter;
  voice: string;
  onConnected?: () => void;
  onClose: (reason?: "blocked" | "failed") => void;
}
