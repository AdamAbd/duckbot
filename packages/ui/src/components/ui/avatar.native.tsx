import * as AvatarPrimitive from "@rn-primitives/avatar";
import { useId } from "react";
import { View } from "react-native";
import { TextClassContext, cn, createBox, textChildren, type BoxProps } from "../../lib/rn";

type AvatarSize = "default" | "sm" | "lg";
const SIZE: Record<AvatarSize, string> = { sm: "size-6", default: "size-8", lg: "size-10" };

function Avatar({ className, size = "default", children, alt }: BoxProps & { size?: AvatarSize; alt?: string }) {
  const id = useId();
  return (
    <TextClassContext.Provider
      value={size === "sm" ? "text-xs text-muted-foreground" : "text-sm text-muted-foreground"}
    >
      <AvatarPrimitive.Root
        alt={alt ?? id}
        className={cn("relative shrink-0 overflow-hidden rounded-full border border-border", SIZE[size], className)}
      >
        {children}
      </AvatarPrimitive.Root>
    </TextClassContext.Provider>
  );
}

function AvatarImage({ className, src }: BoxProps & { src?: string }) {
  if (!src) return null;
  return <AvatarPrimitive.Image source={{ uri: src }} className={cn("aspect-square size-full", className)} />;
}

function AvatarFallback({ className, children }: BoxProps) {
  return (
    <AvatarPrimitive.Fallback className={cn("size-full items-center justify-center rounded-full bg-muted", className)}>
      {textChildren(children)}
    </AvatarPrimitive.Fallback>
  );
}

const AvatarBadge = createBox("absolute bottom-0 right-0 size-2.5 rounded-full border-2 border-background bg-primary");
const AvatarGroup = createBox("flex-row -space-x-2");
function AvatarGroupCount({ className, children }: BoxProps) {
  return (
    <View
      className={cn("size-8 items-center justify-center rounded-full border-2 border-background bg-muted", className)}
    >
      {textChildren(children, "text-sm text-muted-foreground")}
    </View>
  );
}

export { Avatar, AvatarImage, AvatarFallback, AvatarGroup, AvatarGroupCount, AvatarBadge };
