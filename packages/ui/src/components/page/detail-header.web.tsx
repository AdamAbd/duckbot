import { cn } from "../../lib/cn";
import { AppLogo } from "../brand/app-logo";
import type { DetailHeaderProps, LogoTileProps } from "./detail-header.types";

export function LogoTile({ app, name, size = 60, children, className }: LogoTileProps) {
  return (
    <span
      data-slot="logo-tile"
      style={{ width: size, height: size }}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-control border border-border bg-raised shadow-solid-raised",
        className,
      )}
    >
      {app ? (
        <AppLogo app={app} size={size / 2} label={name} />
      ) : (
        (children ?? (
          <span aria-hidden className="text-sm font-medium text-muted-foreground">
            {name.slice(0, 1).toUpperCase()}
          </span>
        ))
      )}
    </span>
  );
}

export function DetailHeader({ title, description, media, action, layout = "row", className }: DetailHeaderProps) {
  const name = (
    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
      <h2 className="text-2xl font-semibold tracking-tight [overflow-wrap:anywhere] text-foreground">{title}</h2>
      {description ? <div className="text-sm text-muted-foreground">{description}</div> : null}
    </div>
  );
  if (layout === "stacked")
    return (
      <header data-slot="detail-header" className={cn("flex w-full flex-col gap-3", className)}>
        <div className="flex items-center justify-between gap-4">
          {media}
          {action}
        </div>
        {name}
      </header>
    );
  return (
    <header data-slot="detail-header" className={cn("flex w-full items-center gap-4", className)}>
      {media}
      {name}
      {action}
    </header>
  );
}
