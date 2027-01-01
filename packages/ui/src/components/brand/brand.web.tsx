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

/** Mobile artwork only. */
export function ExampleBackdrop(_props: { kind: "app" | "skill" }) {
  return null;
}
