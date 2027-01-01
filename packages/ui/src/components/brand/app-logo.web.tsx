import { cn } from "../../lib/cn";
import { LOGO_SRC } from "../../assets/logos.gen";
import type { AppLogoProps } from "./app-logo.types";

/** Real app and vendor logos (Figma `icon/brand-*`). Illustration colours are allowed here. */
export function AppLogo({ app, size = 16, label, className }: AppLogoProps) {
  return (
    <img
      data-slot="app-logo"
      src={LOGO_SRC[app]}
      width={size}
      height={size}
      alt={label ?? ""}
      aria-hidden={label ? undefined : true}
      draggable={false}
      className={cn(
        "shrink-0 select-none",
        ["github", "openai", "codex", "anthropic", "elevenlabs", "vercel"].includes(app) && "dark:invert",
        className,
      )}
      style={{ width: size, height: size }}
    />
  );
}
