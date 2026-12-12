import { View } from "react-native";
import { SvgXml } from "react-native-svg";
import { BRAND_SRC } from "../../assets/brand.gen";
import { cn, svgXml } from "../../lib/rn";
import type { BrandDuckProps, BrandMarkProps } from "./brand.types";

/** Duck Bot logo: brand-blue tile with the yellow duck head. Radius `lg` is a documented exception. */
export function BrandMark({ size = 32, className }: BrandMarkProps) {
  return (
    <View
      role="img"
      aria-label="Duck Bot"
      className={cn("shrink-0 overflow-hidden rounded-lg", className)}
      style={{ width: size, height: size }}
    >
      <SvgXml xml={svgXml(BRAND_SRC["Auth-Brand-Mark"])} width={size} height={size} />
    </View>
  );
}

/** Plain yellow brand duck (480 × 572) for the auth Brand Panel. Width comes from `className`. */
export function BrandDuck({ mirrored = false, className }: BrandDuckProps) {
  return (
    <View
      importantForAccessibility="no-hide-descendants"
      className={cn("w-full", className)}
      // Uniwind has no fractional `aspect-[a/b]`; without a ratio the SVG shrinks to fit (device bug).
      style={{ aspectRatio: 480 / 572, ...(mirrored ? { transform: [{ scaleX: -1 }] } : null) }}
    >
      <SvgXml xml={svgXml(BRAND_SRC["Auth-Brand-Duck"])} width="100%" height="100%" />
    </View>
  );
}
