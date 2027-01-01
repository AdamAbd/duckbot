import { cn } from "../../lib/cn";
import { BRAND_SRC } from "../../assets/brand.gen";
import type { BrandDuckProps, BrandMarkProps } from "./brand.types";

/** Duck Bot logo: brand-blue tile with the yellow duck head. Radius `lg` is a documented exception. */
export function BrandMark({ size = 32, className }: BrandMarkProps) {
  return (
    <img
      data-slot="brand-mark"
      src={BRAND_SRC["Auth-Brand-Mark"]}
      width={size}
      height={size}
      alt="Duck Bot"
      draggable={false}
      className={cn("shrink-0 rounded-lg select-none", className)}
      style={{ width: size, height: size }}
    />
  );
}

/** Plain yellow brand duck for the auth Brand Panel. */
export function BrandDuck({ mirrored = false, className }: BrandDuckProps) {
  return (
    <img
      data-slot="brand-duck"
      src={BRAND_SRC["Auth-Brand-Duck"]}
      alt=""
      aria-hidden
      draggable={false}
      className={cn("select-none", mirrored && "-scale-x-100", className)}
    />
  );
}

export function ComposioIllustration() {
  return <img src={BRAND_SRC["Composio-Key"]} width={358} height={180} alt="" className="w-full" />;
}

/** Decorative circles behind App and Skill examples. */
export function ExampleBackdrop({ kind }: { kind: "app" | "skill" }) {
  const colors =
    kind === "skill" ? ["#dce7f1", "#cdddeb", "#bcd1e4", "#a8c3db"] : ["#eee8da", "#e6ddc9", "#dcd0b5", "#d0c29f"];
  return (
    <svg
      aria-hidden
      className="pointer-events-none absolute inset-0 -z-10 size-full dark:brightness-35"
      viewBox="0 0 358 232"
      preserveAspectRatio="none"
    >
      <rect width="358" height="232" fill={colors[0]} />
      <circle cx="308.596" cy="285.85" r="205.85" fill={colors[1]} />
      <circle cx="324.491" cy="259" r="139.62" fill={colors[2]} />
      <circle cx="339.096" cy="237.52" r="78.76" fill={colors[3]} />
    </svg>
  );
}
