import { View } from "react-native";
import { Text, cn } from "../../lib/rn";
import { COMPUTER_COLOR, type ComputerDotProps, type ComputerLabelProps } from "./computer-label.types";

/** Only for a row that has the name of the computer as its title. */
export function ComputerDot({ color }: ComputerDotProps) {
  return color ? (
    <View aria-hidden className="h-5 justify-center">
      <View className={cn("size-2 rounded-full", COMPUTER_COLOR[color])} />
    </View>
  ) : null;
}

export function ComputerLabel({ name, color, state, className }: ComputerLabelProps) {
  return (
    <View className={cn("w-full min-w-0 flex-row items-center gap-1.5", className)}>
      {color ? <View aria-hidden className={cn("size-2 shrink-0 rounded-full", COMPUTER_COLOR[color])} /> : null}
      <Text numberOfLines={1} className="min-w-0 shrink text-muted-foreground">
        {name}
      </Text>
      {state ? <Text className="shrink-0 text-muted-foreground">{`· ${state}`}</Text> : null}
    </View>
  );
}
