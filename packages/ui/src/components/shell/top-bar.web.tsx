import { cn } from "../../lib/cn";
import { Clock, Ellipsis } from "lucide-react";
import { DuckAvatar, DuckAvatarPair } from "../brand/duck-avatar";
import { Button } from "../ui/button";
import type { BotIdentityProps, TopBarProps } from "./top-bar.types";

/** Duck above a name pill, centred in the Top Bar. Click opens the Bot Panel. */
export function BotIdentity({ name, characters, onSelect, state }: BotIdentityProps) {
  return (
    <button
      type="button"
      data-slot="bot-identity"
      onClick={onSelect}
      className="group/identity flex max-w-full min-w-0 flex-col items-center rounded-control outline-none"
    >
      {characters.length === 2 ? (
        <DuckAvatarPair characters={[characters[0], characters[1]]} size={36} />
      ) : (
        <DuckAvatar character={characters[0]} size={36} state={state ?? "idle"} />
      )}
      <span
        data-slot="bot-name"
        className="-mt-1.5 h-7 max-w-full truncate rounded-control border border-border bg-background px-3 text-sm leading-6.5 font-medium text-foreground transition-colors group-hover/identity:bg-muted"
      >
        {name}
      </span>
    </button>
  );
}

/** Quiet-pill Top Bar (64): centred identity, History and More on the right. No header band. */
export function TopBar({ identity, title, onHistory, onMore, actions, className }: TopBarProps) {
  const hasThreadActions = Boolean(onHistory ?? onMore);
  return (
    <header
      data-slot="top-bar"
      className={cn("relative flex h-header shrink-0 items-center justify-end px-4", className)}
    >
      {identity ? (
        <div className="absolute inset-x-32 top-0 flex justify-center pt-1.5">
          <BotIdentity {...identity} />
        </div>
      ) : title ? (
        <h1 className="pointer-events-none absolute inset-x-16 truncate text-center text-base font-semibold">
          {title}
        </h1>
      ) : null}
      <div data-slot="top-bar-actions" className="relative flex items-center gap-1">
        {actions ??
          (hasThreadActions ? (
            <>
              <Button variant="ghost" size="icon" aria-label="History" onClick={onHistory}>
                <Clock />
              </Button>
              <Button variant="ghost" size="icon" aria-label="More" onClick={onMore}>
                <Ellipsis />
              </Button>
            </>
          ) : null)}
      </div>
    </header>
  );
}
