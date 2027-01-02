import { logoLetter, useLogo } from "../../lib/app-logos";
import { cn } from "../../lib/cn";
import type { AppLogoProps } from "./app-logo.types";

export function AppLogo({ app, size = 16, label, className }: AppLogoProps) {
  const { src, failed, tile } = useLogo(app);
  const style = { width: size, height: size };
  if (!src)
    return (
      <span
        data-slot="app-logo"
        role={label ? "img" : undefined}
        aria-label={label}
        aria-hidden={!label}
        className={cn("shrink-0 place-items-center text-xs select-none", className, "inline-grid")}
        style={style}
      >
        {logoLetter(app)}
      </span>
    );
  return (
    <img
      data-slot="app-logo"
      src={src}
      onError={failed}
      width={size}
      height={size}
      alt={label ?? ""}
      aria-hidden={label ? undefined : true}
      draggable={false}
      className={cn(
        "shrink-0 select-none",
        tile && "rounded-sm bg-white",
        ["resend", "github", "openai", "codex", "anthropic", "elevenlabs", "vercel"].includes(app) && "dark:invert",
        className,
      )}
      style={style}
    />
  );
}
