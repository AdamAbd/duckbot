import type { ReactNode } from "react";
import type { DuckCharacter } from "../../lib/types";

export interface CallPanelProps {
  name: string;
  character: DuckCharacter;
  state: string;
  level: number;
  thinking: boolean;
  again: boolean;
  waiting: boolean;
  approval?: ReactNode;
  approvalInView?: boolean | undefined;
  muted: boolean;
  toggleMute: () => void;
  captions: boolean;
  caption: string;
  toggleCaptions: () => void;
  seconds: number;
  end: () => void;
}
