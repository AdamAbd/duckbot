import { View } from "react-native";
import { Text, cn, textChildren } from "../../lib/rn";
import { AppLogo } from "../brand/app-logo.native";
import type { DetailHeaderProps, LogoTileProps } from "./detail-header.types";

export function LogoTile({ app, name, size = 60, children, className }: LogoTileProps) {
  return (
    <View
      style={{ width: size, height: size }}
      className={cn(
        "shrink-0 items-center justify-center rounded-control border border-border bg-raised shadow-solid-raised",
        className,
      )}
    >
      {app ? (
        <AppLogo app={app} size={size / 2} label={name} />
      ) : (
        (children ?? (
          <Text aria-hidden className="font-medium text-muted-foreground">
            {name.slice(0, 1).toUpperCase()}
          </Text>
        ))
      )}
    </View>
  );
}

export function DetailHeader({ title, description, media, action, layout = "row", className }: DetailHeaderProps) {
  const name = (
    <View className={cn("min-w-0 flex-col gap-0.5", layout === "row" && "flex-1")}>
      <Text role="heading" className="text-2xl font-semibold tracking-tight">
        {title}
      </Text>
      {description ? textChildren(description, "text-muted-foreground") : null}
    </View>
  );
  if (layout === "stacked")
    return (
      <View className={cn("w-full flex-col gap-3", className)}>
        <View className="flex-row items-center justify-between gap-4">
          {media}
          {action}
        </View>
        {name}
      </View>
    );
  return (
    <View className={cn("w-full flex-row items-center gap-4", className)}>
      {media}
      {name}
      {action}
    </View>
  );
}
