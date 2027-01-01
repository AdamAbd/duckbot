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

/** Figma M27. Keep the entire scene visible as the drawer changes width. */
export function ComposioIllustration() {
  return (
    <View className="w-full" importantForAccessibility="no-hide-descendants" style={{ aspectRatio: 358 / 180 }}>
      <SvgXml xml={svgXml(BRAND_SRC["Composio-Key"])} width="100%" height="100%" />
    </View>
  );
}

/** Figma M31 and M29 use the same three circles below the content. */
export function ExampleBackdrop({ kind }: { kind: "app" | "skill" }) {
  const skill = kind === "skill";
  const colors = skill ? ["#dce7f1", "#cdddeb", "#bcd1e4", "#a8c3db"] : ["#eee8da", "#e6ddc9", "#dcd0b5", "#d0c29f"];
  const height = skill ? 208 : 232;
  const xml = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 358 ${height}" preserveAspectRatio="none"><rect width="358" height="${height}" fill="${colors[0]}"/><circle cx="308.596" cy="285.85" r="205.85" fill="${colors[1]}"/><circle cx="324.491" cy="259" r="139.62" fill="${colors[2]}"/><circle cx="339.096" cy="237.52" r="78.76" fill="${colors[3]}"/></svg>`;
  return (
    <View pointerEvents="none" className="absolute inset-0" importantForAccessibility="no-hide-descendants">
      <SvgXml xml={xml} width="100%" height="100%" />
    </View>
  );
}
