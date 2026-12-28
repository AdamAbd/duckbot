import { Reply, X } from "lucide-react-native";
import { Pressable, View } from "react-native";
import { Icon, Text, cn } from "../../lib/rn";
import { Button } from "../ui/button.native";
import type { QuoteProps } from "./quote.types";

/** **Quote**: what a message replies to. In the Composer (`onRemove`), or above a sent message. */
export function Quote({ text: quoted, authorName, onSelect, onRemove, disabled = false, className }: QuoteProps) {
  const text = authorName ? `${authorName}: ${quoted}` : quoted;
  const line = (
    <>
      <Icon as={Reply} size={14} className="text-muted-foreground" />
      <Text numberOfLines={1} className="shrink text-muted-foreground">
        {text.replace(/\s+/g, " ")}
      </Text>
    </>
  );
  if (onRemove) {
    return (
      <View className={cn("flex-row items-center gap-1 pl-2", className)}>
        <View aria-label={`Reply to ${text}`} className="min-w-0 flex-1 flex-row items-center gap-1.5">
          {line}
        </View>
        <Button variant="ghost" size="icon" aria-label="Remove quote" disabled={disabled} onPress={onRemove}>
          <Icon as={X} />
        </Button>
      </View>
    );
  }
  return (
    <Pressable
      disabled={!onSelect}
      onPress={onSelect}
      hitSlop={12}
      role={onSelect ? "button" : undefined}
      aria-label={`Reply to ${text}`}
      className={cn("max-w-[318px] flex-row items-center gap-1.5 self-end", className)}
    >
      {line}
    </Pressable>
  );
}
