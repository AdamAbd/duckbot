import { cn } from "../../lib/cn";
import type { BoxProps, IconProps, TextProps } from "./box.types";

/** Layout container for shared screens (`div`). */
function Box({ className, children, ...props }: BoxProps) {
  return (
    <div className={className} {...props}>
      {children}
    </div>
  );
}

/** Body text for shared screens. */
function Text({ as: Tag = "p", className, children, ...props }: TextProps) {
  return (
    <Tag className={cn(Tag === "pre" && "whitespace-pre-wrap break-words font-mono", className)} {...props}>
      {children}
    </Tag>
  );
}

/** Lucide icon (16 px, current colour unless `className` says otherwise). */
function Icon({ as: Component, className, filled }: IconProps) {
  return <Component aria-hidden className={cn("size-4", filled && "fill-current", className)} />;
}

export { Box, Icon, Text };
