import { cn } from "../../lib/cn";
import { duckAvatarSrc } from "./duck-avatar-src";
import { DUCK_MOTION, type DuckAvatarPairProps, type DuckAvatarProps } from "./duck-avatar.types";

/**
 * `duckvatar` sticker. M8: six states (`idle`, `thinking`, `working`, `waiting`, `blocked`,
 * `done`) animate with CSS (`duck-*` keyframes in styles.css). Reduced motion keeps it still.
 */
export function DuckAvatar({ character, size = 48, label, state = "idle", className }: DuckAvatarProps) {
  const motion = DUCK_MOTION[state];
  return (
    <img
      data-slot="duck-avatar"
      data-state={state}
      src={duckAvatarSrc(character, size)}
      width={size}
      height={size}
      alt={label ?? ""}
      aria-hidden={label ? undefined : true}
      draggable={false}
      className={cn("shrink-0 select-none", motion.kind !== "none" && `duck-${motion.kind}`, className)}
      style={{ width: size, height: size }}
    />
  );
}

/** Two overlapping ducks for a Group (Bot Identity Kind=Group, Pinned Tile Kind=Group). */
export function DuckAvatarPair({ characters, size = 48, className }: DuckAvatarPairProps) {
  const inner = Math.round(size * 0.72);
  return (
    <span
      data-slot="duck-avatar-pair"
      className={cn("relative inline-block shrink-0", className)}
      style={{ width: size, height: size }}
    >
      <DuckAvatar character={characters[0]} size={inner} className="absolute top-0 left-0" />
      <DuckAvatar character={characters[1]} size={inner} className="absolute right-0 bottom-0" />
    </span>
  );
}
