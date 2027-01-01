import { ChevronLeft, Ellipsis, Hash, Monitor } from "lucide-react-native";
import * as React from "react";
import { Pressable, View, useWindowDimensions } from "react-native";
import { Icon, Text, cn } from "../../lib/rn";
import { ShellContext } from "../../lib/rn-shell";
import { AppLogo } from "../brand/app-logo.native";
import { DuckAvatar, DuckAvatarPair } from "../brand/duck-avatar.native";
import { Button } from "../ui/button.native";
import type { BotIdentityProps, TopBarProps } from "./top-bar.types";

const PILL =
  "h-12 max-w-full shrink flex-row items-center gap-2 rounded-control border border-border bg-raised pr-4.5 pl-2.5 shadow-solid-raised";

/** One raised pill with the avatar, the name and the Model. Tap opens the Bot Panel. */
export function BotIdentity({ name, characters, detail, logo, onSelect, state }: BotIdentityProps) {
  const content = (
    <>
      {!characters ? (
        <Icon as={Hash} className="ml-1 size-5 text-muted-foreground" />
      ) : characters.length === 2 ? (
        <DuckAvatarPair characters={[characters[0], characters[1]]} size={36} />
      ) : (
        <DuckAvatar character={characters[0]} size={36} state={state ?? "idle"} />
      )}
      <View className="min-w-0 shrink flex-col">
        <Text numberOfLines={1} className="font-semibold">
          {name}
        </Text>
        {detail ? (
          <View className="min-w-0 flex-row items-center gap-1.25">
            {logo ? <AppLogo app={logo} size={12} /> : null}
            <Text numberOfLines={1} className="shrink text-xs text-muted-foreground">
              {detail}
            </Text>
          </View>
        ) : null}
      </View>
    </>
  );
  if (!onSelect) return <View className={PILL}>{content}</View>;
  return (
    <Pressable
      role="button"
      aria-label={detail ? `${name}, ${detail}` : name}
      onPress={onSelect}
      className={cn(PILL, "active:bg-accent")}
    >
      {content}
    </Pressable>
  );
}

/**
 * Mobile Top Bar (56): Back with the pill beside it, or the avatar with a centred title. The
 * actions are on the right. The pill gets shorter before it reaches them.
 */
export function TopBar({
  identity,
  title,
  onWork,
  workOpen = false,
  onMore,
  onBack,
  leading,
  actions,
  className,
}: TopBarProps) {
  const account = React.useContext(ShellContext)?.account;
  const { width, fontScale } = useWindowDimensions();
  // The avatar, actions, margins and tab padding stay fixed. The title and tab labels scale together.
  const stack = Boolean(leading && title && width < 232 + 120 * fontScale);

  return (
    <>
      <View className={cn("relative h-14 shrink-0 flex-row items-center gap-2 px-4", className)}>
        {title && !identity && (!leading || stack) ? (
          <View pointerEvents="none" className="absolute inset-x-20 inset-y-0 items-center justify-center">
            <Text role="heading" numberOfLines={1} className="text-base font-semibold">
              {title}
            </Text>
          </View>
        ) : null}
        {onBack ? (
          <Button variant="outline" size="icon" aria-label="Back" onPress={onBack} className="size-11">
            <Icon as={ChevronLeft} className="size-5" />
          </Button>
        ) : (
          account
        )}
        {stack ? null : leading}
        <View className="min-w-0 flex-1 flex-row">
          {identity ? (
            <BotIdentity {...identity} />
          ) : title && leading && !stack ? (
            // The view switch takes the space of a centred title.
            <Text role="heading" numberOfLines={1} className="flex-1 text-center text-base font-semibold">
              {title}
            </Text>
          ) : null}
        </View>
        <View
          className={cn(
            "shrink-0 flex-row items-center gap-1",
            (actions || onWork || onMore) && "rounded-control border border-border bg-raised p-px shadow-solid-raised",
          )}
        >
          {actions ?? (
            <>
              {onWork ? (
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Work"
                  aria-expanded={workOpen}
                  onPress={onWork}
                  className="size-10"
                >
                  <Icon as={Monitor} className="size-5" />
                </Button>
              ) : null}
              {onMore ? (
                <Button variant="ghost" size="icon" aria-label="More" onPress={onMore} className="size-10">
                  <Icon as={Ellipsis} className="size-5" />
                </Button>
              ) : null}
            </>
          )}
        </View>
      </View>
      {stack ? <View className="min-h-12 justify-center self-start px-4">{leading}</View> : null}
    </>
  );
}
