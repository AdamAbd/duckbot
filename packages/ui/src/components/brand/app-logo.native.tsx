import { Image, View } from "react-native";
import { SvgXml } from "react-native-svg";
import { logoLetter, useLogo } from "../../lib/app-logos";
import { Text, cn, svgXml } from "../../lib/rn";
import type { AppLogoProps } from "./app-logo.types";

/** Real app and vendor logos (Figma `icon/brand-*`), drawn with `react-native-svg`. */
export function AppLogo({ app, size = 16, label, className }: AppLogoProps) {
  const { src, failed } = useLogo(app);
  return (
    <View
      role={label ? "img" : undefined}
      aria-label={label}
      importantForAccessibility={label ? "yes" : "no-hide-descendants"}
      className={cn("shrink-0 items-center justify-center", src && "rounded-sm bg-white", className)}
      style={{ width: size, height: size }}
    >
      {!src ? (
        <Text className="text-xs">{logoLetter(app)}</Text>
      ) : app.startsWith("app-") ? (
        <Image source={{ uri: src }} onError={failed} style={{ width: size, height: size }} />
      ) : (
        <SvgXml xml={svgXml(src)} width={size} height={size} onError={failed} />
      )}
    </View>
  );
}
