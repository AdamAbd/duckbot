import type { LucideIcon } from "lucide-react-native";
import { View, type ViewProps } from "react-native";
import { Icon as RnIcon, Text as RnText, cn, textChildren } from "../../lib/rn";
import type { BoxProps, IconProps, TextProps } from "./box.types";

/** Layout container for shared screens (`View`). Web-only props are dropped. */
function Box({ className, children, id, role, "aria-label": label, "data-testid": testID }: BoxProps) {
  return (
    <View className={className} nativeID={id} role={role as ViewProps["role"]} aria-label={label} testID={testID}>
      {textChildren(children)}
    </View>
  );
}

/** Body text for shared screens (`pre` → monospace). */
function Text({ as, className, children, id, "data-testid": testID }: TextProps) {
  return (
    <RnText
      className={cn(as === "pre" && "font-mono", as === "h3" && "font-medium", className)}
      nativeID={id}
      role={as === "h3" ? "heading" : undefined}
      testID={testID}
    >
      {children}
    </RnText>
  );
}

/** Lucide icon (`lucide-react-native` through the Metro alias). */
function Icon({ as, className, filled }: IconProps) {
  return <RnIcon as={as as LucideIcon} className={className} filled={filled} />;
}

export { Box, Icon, Text };
