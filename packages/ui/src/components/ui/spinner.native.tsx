import { ActivityIndicator } from "react-native";
import { COLOR, cn } from "../../lib/rn";
import type { SpinnerProps } from "./spinner.types";

/** 16 px system spinner in the current text colour (default foreground). */
function Spinner({ className, color, ...props }: SpinnerProps) {
  return (
    <ActivityIndicator
      size={16}
      color={typeof color === "string" ? color : COLOR.mutedForeground}
      accessibilityLabel={typeof props["aria-label"] === "string" ? (props["aria-label"] as string) : "Loading"}
      className={cn("size-4", className)}
    />
  );
}

export { Spinner };
