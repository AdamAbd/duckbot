import * as React from "react";
import { Pressable, ScrollView, View, type ViewProps } from "react-native";
import { Text, TextClassContext, cn, pressHandler, textChildren, type BoxProps, type PressProps } from "../../lib/rn";
import { Button } from "./button.native";
import type {
  AttachmentMediaVariant,
  AttachmentOrientation,
  AttachmentProps,
  AttachmentSize,
} from "./attachment.types";

type AttachmentState = "idle" | "uploading" | "processing" | "error" | "done";

const Ctx = React.createContext<{ size: AttachmentSize; orientation: AttachmentOrientation; state: AttachmentState }>({
  size: "default",
  orientation: "horizontal",
  state: "done",
});

const SIZE: Record<AttachmentSize, string> = {
  default: "gap-2 p-2",
  sm: "gap-2.5 p-1.5",
  xs: "gap-1.5 p-1",
};

function Attachment({
  className,
  children,
  size = "default",
  orientation = "horizontal",
  state = "done",
  ...props
}: AttachmentProps & { state?: AttachmentState }) {
  return (
    <Ctx.Provider value={{ size, orientation, state }}>
      <View
        className={cn(
          "relative max-w-full min-w-0 shrink-0 rounded-surface border bg-card",
          orientation === "vertical" ? "w-30 flex-col" : "flex-row items-center",
          state === "error" ? "border-alpha-destructive-30" : "border-border",
          state === "idle" && "border-dashed",
          SIZE[size],
          className,
        )}
        {...(props as ViewProps)}
      >
        <TextClassContext.Provider value={size === "default" ? undefined : "text-xs"}>
          {children}
        </TextClassContext.Provider>
      </View>
    </Ctx.Provider>
  );
}

function AttachmentMedia({ className, children, variant = "icon" }: BoxProps & { variant?: AttachmentMediaVariant }) {
  const { size, orientation, state } = React.useContext(Ctx);
  return (
    <View
      className={cn(
        "relative aspect-square shrink-0 items-center justify-center overflow-hidden rounded-control",
        orientation === "vertical" ? "w-full" : size === "sm" ? "w-8" : size === "xs" ? "w-7" : "w-10",
        state === "error" ? "bg-alpha-destructive-10" : "bg-muted",
        variant === "image" && state !== "done" && state !== "idle" && "opacity-60",
        className,
      )}
    >
      <TextClassContext.Provider value={state === "error" ? "text-destructive" : undefined}>
        {children}
      </TextClassContext.Provider>
    </View>
  );
}

function AttachmentContent({ className, children }: BoxProps) {
  const { orientation } = React.useContext(Ctx);
  return (
    // `flex-1` (basis 0) collapses to zero width when the card sizes to its content (chips, message files).
    <View className={cn("max-w-full min-w-0 shrink grow", orientation === "vertical" && "px-1", className)}>
      {textChildren(children)}
    </View>
  );
}

function AttachmentTitle({ className, children }: BoxProps) {
  const { state } = React.useContext(Ctx);
  return (
    <Text
      numberOfLines={1}
      className={cn(
        "min-w-0 font-medium",
        (state === "uploading" || state === "processing") && "opacity-60",
        className,
      )}
    >
      {children}
    </Text>
  );
}

function AttachmentDescription({ className, children }: BoxProps) {
  const { state } = React.useContext(Ctx);
  return (
    <Text
      numberOfLines={1}
      className={cn(
        "mt-0.5 min-w-0 text-xs",
        state === "error" ? "text-destructive" : "text-muted-foreground",
        className,
      )}
    >
      {children}
    </Text>
  );
}

function AttachmentActions({ className, children }: BoxProps) {
  const { orientation } = React.useContext(Ctx);
  return (
    <View
      className={cn(
        "relative z-20 shrink-0 flex-row items-center",
        orientation === "vertical" && "absolute top-3 right-3 gap-1",
        className,
      )}
    >
      {children}
    </View>
  );
}

function AttachmentAction({
  className,
  children,
  variant = "ghost",
  size = "icon-xs",
  ...props
}: BoxProps & { variant?: "ghost" | "outline" | "secondary"; size?: "icon-xs" | "icon-sm" }) {
  return (
    <Button variant={variant} size={size} className={className} {...props}>
      {children}
    </Button>
  );
}

function AttachmentTrigger({ className, children, onPress, onClick, ...props }: BoxProps & PressProps) {
  return (
    <Pressable
      className={cn("absolute inset-0 z-10", className)}
      onPress={pressHandler({ onPress, onClick })}
      {...(props as ViewProps)}
    >
      {textChildren(children)}
    </Pressable>
  );
}

function AttachmentGroup({ className, children }: BoxProps) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      className="min-w-0 grow-0"
      contentContainerClassName={cn("gap-3 py-1", className)}
    >
      {children}
    </ScrollView>
  );
}

export {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentDescription,
  AttachmentGroup,
  AttachmentMedia,
  AttachmentTitle,
  AttachmentTrigger,
};
