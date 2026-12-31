import { cn } from "../../lib/cn";
import { Ellipsis, Hash, Monitor } from "lucide-react";
import { AppLogo } from "../brand/app-logo";
import { DuckAvatar, DuckAvatarPair } from "../brand/duck-avatar";
import { Button } from "../ui/button";
import type { BotIdentityProps, TopBarProps } from "./top-bar.types";

const PILL = "h-12 max-w-full min-w-0 shrink justify-start gap-2 pr-4.5 pl-2.5 text-left";

/** One raised pill with the avatar, the name and the Model. Click opens the Bot Panel. */
export function BotIdentity({ name, characters, detail, logo, onSelect, state }: BotIdentityProps) {
  const content = (
    <>
      {!characters ? (
        <Hash className="ml-1 size-5 shrink-0 text-muted-foreground" aria-hidden />
      ) : characters.length === 2 ? (
        <DuckAvatarPair characters={[characters[0], characters[1]]} size={36} />
      ) : (
        <DuckAvatar character={characters[0]} size={36} state={state ?? "idle"} />
      )}
      <span className="flex min-w-0 flex-col">
        <span data-slot="bot-name" title={name} className="truncate text-sm leading-5 font-semibold text-foreground">
          {name}
        </span>{" "}
        {detail ? (
          <span className="flex min-w-0 items-center gap-1.25 text-xs leading-4 font-normal text-muted-foreground">
            {logo ? <AppLogo app={logo} size={12} /> : null}
            <span data-slot="bot-detail" title={detail} className="truncate">
              {detail}
            </span>
          </span>
        ) : null}
      </span>
    </>
  );
  if (!onSelect)
    return (
      <div
        data-slot="bot-identity"
        className={cn("flex items-center rounded-control border border-border bg-raised shadow-solid-raised", PILL)}
      >
        {content}
      </div>
    );
  return (
    <Button variant="outline" data-slot="bot-identity" onClick={onSelect} className={PILL}>
      {content}
    </Button>
  );
}

/**
 * Top Bar (64): the pill or the title in the centre, the actions on the right. With little space the
 * centre moves and gets shorter, so it never covers an action.
 */
export function TopBar({
  identity,
  title,
  onWork,
  workOpen = false,
  onMore,
  leading,
  actions,
  className,
}: TopBarProps) {
  return (
    <header
      data-slot="top-bar"
      className={cn("flex h-header shrink-0 items-center gap-2 px-4", identity && "md:pr-2 md:pl-6", className)}
    >
      {/* As wide as `Show sidebar`, which is here when the sidebar is hidden. */}
      {leading ? (
        <div className="flex flex-1 basis-0 items-center group-has-[[data-collapsed=web]]/shell:pl-10">{leading}</div>
      ) : (
        <div aria-hidden="true" className="min-w-8 flex-1 basis-0" />
      )}
      {identity ? (
        <BotIdentity {...identity} />
      ) : title ? (
        <h1 className="min-w-0 truncate text-base font-semibold">{title}</h1>
      ) : null}
      <div data-slot="top-bar-actions" className="flex flex-1 basis-0 items-center justify-end gap-1">
        {actions ?? (
          <>
            {onWork ? (
              <Button variant="ghost" size="icon" aria-label="Work" aria-expanded={workOpen} onClick={onWork}>
                <Monitor className="size-4.5" />
              </Button>
            ) : null}
            {onMore ? (
              <Button variant="ghost" size="icon" aria-label="More" onClick={onMore}>
                <Ellipsis className="size-4.5" />
              </Button>
            ) : null}
          </>
        )}
      </div>
    </header>
  );
}
