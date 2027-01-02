import { Image, View } from "react-native";
import { withUniwind } from "uniwind";
import { SvgXml } from "react-native-svg";
import { logoLetter, useLogo } from "../../lib/app-logos";
import { Text, cn, svgXml } from "../../lib/rn";
import type { AppLogoProps } from "./app-logo.types";

const ThemedLogo = withUniwind(SvgXml, {
  color: { fromClassName: "className", styleProperty: "color" },
});

/** Figma supplies the SVG files. Other Apps use local PNG files. */
export function AppLogo({ app, size = 16, label, className }: AppLogoProps) {
  const { src, failed, tile } = useLogo(app);
  const white = tile || app === "github" || app === "elevenlabs";
  return (
    <View
      role={label ? "img" : undefined}
      aria-label={label}
      importantForAccessibility={label ? "yes" : "no-hide-descendants"}
      className={cn("shrink-0 items-center justify-center", white && src && "rounded-sm bg-white", className)}
      style={{ width: size, height: size }}
    >
      {!src ? (
        <Text className="text-xs">{logoLetter(app)}</Text>
      ) : app.startsWith("app-") ? (
        <Image source={{ uri: src }} onError={failed} style={{ width: size, height: size }} />
      ) : app === "resend" || app === "openai" || app === "codex" || app === "vercel" ? (
        <ThemedLogo
          className="text-foreground"
          xml={svgXml(src).replace(/fill="(?:black|#111111|#000000)"/, 'fill="currentColor"')}
          width={size}
          height={size}
          onError={failed}
        />
      ) : (
        <SvgXml xml={svgXml(src)} width={size} height={size} onError={failed} />
      )}
    </View>
  );
}
