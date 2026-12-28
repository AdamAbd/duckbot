import * as React from "react";
import { View } from "react-native";
import { Text, TextClassContext, cn, createBox, textChildren, type BoxProps } from "../../lib/rn";
import type { AlertVariant } from "./alert.types";

/** Only the status text and its icon have a color. */
const TONE: Record<AlertVariant, string> = {
  default: "text-card-foreground",
  destructive: "text-destructive",
  warning: "text-warning",
};

function AlertTitle({ className, children }: BoxProps) {
  return <Text className={cn("font-medium", className)}>{children}</Text>;
}

function AlertDescription({ className, children }: BoxProps) {
  return <Text className={cn("text-sm text-muted-foreground", className)}>{children}</Text>;
}

const AlertAction = createBox("absolute right-2 top-2");

/**
 * Card-filled alert. `destructive` (errors) and `warning` color only the title and the icon. Like the web grid
 * (`grid-cols-[auto_1fr]`), the icon sits in its own column and title + description stack beside
 * it, so long copy wraps instead of running out of the card.
 */
function Alert({ className, variant = "default", children }: BoxProps & { variant?: AlertVariant }) {
  const text: React.ReactNode[] = [];
  const icon: React.ReactNode[] = [];
  const below: React.ReactNode[] = [];
  React.Children.forEach(children, (child) => {
    if (React.isValidElement(child) && (child.type === AlertTitle || child.type === AlertDescription)) text.push(child);
    else if (typeof child === "string" || typeof child === "number") text.push(textChildren(child));
    else if (child == null || child === false) return;
    // A button after the text goes below it.
    else (text.length > 0 ? below : icon).push(child);
  });
  return (
    <TextClassContext.Provider value={TONE[variant]}>
      <View
        role="alert"
        className={cn(
          "w-full flex-row gap-2 rounded-surface border border-border bg-card px-2.5 shadow-solid-card py-2",
          className,
        )}
      >
        {icon.length > 0 ? <View className="pt-0.5">{icon}</View> : null}
        <View className="min-w-0 flex-1 gap-0.5">
          {text}
          {below}
        </View>
      </View>
    </TextClassContext.Provider>
  );
}

export { Alert, AlertTitle, AlertDescription, AlertAction };
