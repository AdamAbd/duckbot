import { cn } from "../../lib/cn";
import type { ProgressRingProps } from "./progress-ring.types";

const RADIUS = 9;
const LENGTH = 2 * Math.PI * RADIUS;

export function ProgressRing({ value, label, variant = "tile" }: ProgressRingProps) {
  const button = variant === "button";
  return (
    <svg
      role="progressbar"
      aria-label={label}
      aria-valuenow={value}
      aria-valuemin={0}
      aria-valuemax={100}
      viewBox="0 0 22 22"
      className={cn(
        "-rotate-90",
        button ? "pointer-events-none absolute inset-0 size-7" : "size-5.5",
        value === undefined && "animate-spin motion-reduce:animate-none",
      )}
      fill="none"
      strokeWidth={button ? 1.75 : 2.5}
    >
      <circle cx={11} cy={11} r={RADIUS} className={button ? "stroke-primary-foreground/30" : "stroke-border"} />
      <circle
        cx={11}
        cy={11}
        r={RADIUS}
        className={button ? "stroke-primary-foreground" : "stroke-foreground"}
        strokeLinecap="round"
        strokeDasharray={LENGTH}
        strokeDashoffset={LENGTH * (1 - (value ?? 25) / 100)}
      />
    </svg>
  );
}
