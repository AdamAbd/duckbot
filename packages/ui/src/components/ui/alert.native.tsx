import * as React from "react";
import { View } from "react-native";
import { Text, TextClassContext, cn, createBox, textChildren, type BoxProps } from "../../lib/rn";

const AlertVariant = React.createContext<"default" | "destructive">("default");

function AlertTitle({ className, children }: BoxProps) {
  return <Text className={cn("font-medium", className)}>{children}</Text>;
}

function AlertDescription({ className, children }: BoxProps) {
  const variant = React.useContext(AlertVariant);
  // Web: `*:data-[slot=alert-description]:text-destructive/90` inside a destructive alert.
  return (
    <Text
      className={cn("text-sm", variant === "destructive" ? "text-destructive" : "text-muted-foreground", className)}
    >
      {children}
    </Text>
  );
}

const AlertAction = createBox("absolute right-2 top-2");

/**
 * Card-filled alert. `destructive` turns the text red (errors only). Like the web grid
 * (`grid-cols-[auto_1fr]`), the icon sits in its own column and title + description stack beside
 * it, so long copy wraps instead of running out of the card.
 */
function Alert({ className, variant = "default", children }: BoxProps & { variant?: "default" | "destructive" }) {
  const text: React.ReactNode[] = [];
  const other: React.ReactNode[] = [];
  React.Children.forEach(children, (child) => {
    if (React.isValidElement(child) && (child.type === AlertTitle || child.type === AlertDescription)) text.push(child);
    else if (typeof child === "string" || typeof child === "number") text.push(textChildren(child));
    else if (child != null && child !== false) other.push(child);
  });
  return (
    <AlertVariant.Provider value={variant}>
      <TextClassContext.Provider value={variant === "destructive" ? "text-destructive" : "text-card-foreground"}>
        <View
          role="alert"
          className={cn("w-full flex-row gap-2 rounded-surface border border-border bg-card px-2.5 py-2", className)}
        >
          {other.length > 0 ? <View className="pt-0.5">{other}</View> : null}
          <View className="min-w-0 flex-1 gap-0.5">{text}</View>
        </View>
      </TextClassContext.Provider>
    </AlertVariant.Provider>
  );
}

export { Alert, AlertTitle, AlertDescription, AlertAction };
