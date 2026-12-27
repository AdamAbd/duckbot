import { Ellipsis, History, Menu } from "lucide-react-native";
import * as React from "react";
import { Pressable, View } from "react-native";
import { Icon, Text, cn } from "../../lib/rn";
import { ShellContext } from "../../lib/rn-shell";
import { DuckAvatar, DuckAvatarPair } from "../brand/duck-avatar.native";
import { Button } from "../ui/button.native";
import type { BotIdentityProps, TopBarProps } from "./top-bar.types";

/** Duck above a name pill, centred in the Top Bar (L2). Tap opens Bot settings. */
export function BotIdentity({ name, characters, onSelect, state }: BotIdentityProps) {
  return (
    <Pressable
      role="button"
      aria-label={name}
      onPress={onSelect}
      className="flex-col items-center max-w-full rounded-control"
    >
      {characters.length === 2 ? (
        <DuckAvatarPair characters={[characters[0], characters[1]]} size={36} />
      ) : (
        <DuckAvatar character={characters[0]} size={36} state={state ?? "idle"} />
      )}
      <View className="-mt-1.5 h-7 max-w-full flex-row items-center rounded-control border border-border bg-background px-3 shadow-sm">
        <Text numberOfLines={1} className="font-medium">
          {name}
        </Text>
      </View>
    </Pressable>
  );
}

/**
 * Mobile Top Bar (64): hamburger on the left, identity in the centre, More on the right.
 * Keep the identity clear of the History and More actions.
 */
export function TopBar({ identity, title, onHistory, onMore, onMenu, actions, className }: TopBarProps) {
  const shell = React.useContext(ShellContext);
  const menu = onMenu ?? shell?.openSidebar;

  return (
    <View className={cn("relative h-header shrink-0 flex-row items-center justify-between px-2", className)}>
      {identity ? (
        <View pointerEvents="box-none" className="absolute inset-x-20 top-0 items-center pt-1.5">
          <BotIdentity {...identity} />
        </View>
      ) : title ? (
        <View pointerEvents="none" className="absolute inset-x-20 inset-y-0 items-center justify-center">
          <Text role="heading" numberOfLines={1} className="text-base font-semibold">
            {title}
          </Text>
        </View>
      ) : null}
      {menu ? (
        <Button variant="ghost" size="icon" aria-label="Menu" onPress={menu}>
          <Icon as={Menu} className="size-5" />
        </Button>
      ) : (
        <View />
      )}
      <View
        className={cn(
          "flex-row items-center gap-1",
          (actions || onHistory || onMore) && "rounded-control border border-border bg-background p-0.5 shadow-sm",
        )}
      >
        {actions ?? (
          <>
            {onHistory ? (
              <Button variant="ghost" size="icon-sm" aria-label="History" onPress={onHistory}>
                <Icon as={History} className="size-5" />
              </Button>
            ) : null}
            {onMore ? (
              <Button variant="ghost" size="icon-sm" aria-label="More" onPress={onMore}>
                <Icon as={Ellipsis} className="size-5" />
              </Button>
            ) : null}
          </>
        )}
      </View>
    </View>
  );
}
