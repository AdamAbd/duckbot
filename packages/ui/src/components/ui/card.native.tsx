import * as React from "react";
import { View, type ViewProps } from "react-native";
import { TextClassContext, cn, createBox, createText, textChildren, type BoxProps } from "../../lib/rn";
import { Button } from "./button.native";

/** Card: card fill, border, `surface` radius, 16 padding and gap (calm UI card spec). */
function Card({ className, size = "default", children, ...props }: BoxProps & { size?: "default" | "sm" }) {
  // Web drops the bottom padding when a footer is present (`has-[card-footer]:pb-0`): the muted footer is the edge.
  const hasFooter = React.Children.toArray(children).some((c) => React.isValidElement(c) && c.type === CardFooter);
  return (
    <TextClassContext.Provider value="text-card-foreground">
      <View
        className={cn(
          "overflow-hidden rounded-surface border border-border bg-card shadow-solid-card",
          size === "sm" ? "gap-3 py-3" : "gap-4 py-4",
          hasFooter && "pb-0",
          className,
        )}
        {...(props as ViewProps)}
      >
        {textChildren(children)}
      </View>
    </TextClassContext.Provider>
  );
}

const CardHeader = createBox("gap-1 px-4");
const CardTitle = createText("text-sm font-medium");
const CardDescription = createText("text-sm text-muted-foreground");
const CardAction = createBox("absolute right-4 top-0");
const CardContent = createBox("px-4");
const CardFooter = createBox("flex-row items-center border-t border-border bg-alpha-muted-50 p-4");

/** A card that is one button. */
function CardButton({ className, ...props }: React.ComponentProps<typeof Button>) {
  return (
    <Button
      variant="outline"
      className={cn(
        "h-auto min-w-0 items-start justify-start rounded-surface bg-card p-3.5 shadow-solid-card",
        className,
      )}
      {...props}
    />
  );
}

export { Card, CardButton, CardHeader, CardFooter, CardTitle, CardAction, CardDescription, CardContent };
