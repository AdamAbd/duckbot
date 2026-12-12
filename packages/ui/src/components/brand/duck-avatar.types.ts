import type { DuckCharacter } from "../../lib/types";

/**
 * M8 animated `duckvatar` states. Motion is small and transform/opacity only, and it stops when
 * the OS asks for reduced motion. Never a per-Bot colour or theme.
 */
export const DUCK_STATES = ["idle", "thinking", "working", "waiting", "blocked", "done"] as const;
export type DuckState = (typeof DUCK_STATES)[number];

/** Motion of each state, shared by web (CSS) and native (Animated). */
export const DUCK_MOTION: Record<
  DuckState,
  { kind: "none" | "tilt" | "bob" | "breathe" | "dim" | "pop"; ms: number; loop: boolean }
> = {
  idle: { kind: "none", ms: 0, loop: false },
  thinking: { kind: "tilt", ms: 2400, loop: true },
  working: { kind: "bob", ms: 1000, loop: true },
  waiting: { kind: "breathe", ms: 2400, loop: true },
  blocked: { kind: "dim", ms: 0, loop: false },
  done: { kind: "pop", ms: 320, loop: false },
};

/** State from a live turn: `working`/`thinking` while it runs, `waiting` on an Approval. */
export function duckStateFor(input: {
  status?: "idle" | "working" | "waiting" | "done" | "failed" | "stopped" | null;
  step?: string | null;
  paused?: boolean;
}): DuckState {
  if (input.paused) return "blocked";
  switch (input.status) {
    case "working":
      return input.step ? "working" : "thinking";
    case "waiting":
      return "waiting";
    case "failed":
      return "blocked";
    case "done":
      return "done";
    default:
      return "idle";
  }
}

export interface DuckAvatarProps {
  /** Which drawn duck to show. */
  character: DuckCharacter;
  /** Rendered size in px. Figma uses 52, 48, 40, 36, 32, 28, 22, 20 and 16. At 20 or less the tight 16 crop is used. */
  size?: number;
  /** Accessible name. Leave empty when a visible name sits next to the avatar. */
  label?: string;
  /** M8 animation state. Default `idle` (the static sticker). */
  state?: DuckState;
  className?: string;
}

export interface DuckAvatarPairProps {
  /** Two members of a Group. The second duck overlaps the first, bottom-right. */
  characters: readonly [DuckCharacter, DuckCharacter];
  size?: number;
  className?: string;
}
