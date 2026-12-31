import { View } from "react-native";
import { SvgXml } from "react-native-svg";
import { withUniwind } from "uniwind";
import { LOGO_SRC } from "../../assets/logos.gen";
import { cn, svgXml } from "../../lib/rn";
import type { AppLogoProps } from "./app-logo.types";

const ThemedLogo = withUniwind(SvgXml, {
  color: { fromClassName: "className", styleProperty: "color" },
});

/** Real app and vendor logos (Figma `icon/brand-*`), drawn with `react-native-svg`. */
export function AppLogo({ app, size = 16, label, className }: AppLogoProps) {
  return (
    <View
      role={label ? "img" : undefined}
      aria-label={label}
      importantForAccessibility={label ? "yes" : "no-hide-descendants"}
      className={cn("shrink-0", className)}
      style={{ width: size, height: size }}
    >
      {app === "github" || app === "openai" ? (
        <ThemedLogo
          className="text-foreground"
          xml={svgXml(LOGO_SRC[app]).replace('fill="black"', 'fill="currentColor"')}
          width={size}
          height={size}
        />
      ) : (
        <SvgXml xml={svgXml(LOGO_SRC[app])} width={size} height={size} />
      )}
    </View>
  );
}
