import * as React from "react";
import { Pressable, View } from "react-native";
import { call, cn, textChildren, type BoxProps } from "../../lib/rn";

const CollapsibleContext = React.createContext<{ open: boolean; setOpen: (open: boolean) => void }>({
  open: false,
  setOpen: () => {},
});

export function useCollapsible() {
  return React.useContext(CollapsibleContext);
}

function Collapsible({
  className,
  children,
  open,
  defaultOpen,
  onOpenChange,
}: BoxProps & {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: unknown;
}) {
  const [inner, setInner] = React.useState(Boolean(defaultOpen));
  const current = typeof open === "boolean" ? open : inner;
  const ctx = React.useMemo(
    () => ({
      open: current,
      setOpen: (next: boolean) => {
        setInner(next);
        call(onOpenChange, next);
      },
    }),
    [current, onOpenChange],
  );
  return (
    <CollapsibleContext.Provider value={ctx}>
      <View className={className}>{children}</View>
    </CollapsibleContext.Provider>
  );
}

/** A single element child (Button) gets the toggle as `onPress`; other children are wrapped. */
function CollapsibleTrigger({ className, children }: BoxProps) {
  const { open, setOpen } = React.useContext(CollapsibleContext);
  if (React.isValidElement<{ onPress?: unknown }>(children) && children.type !== View) {
    const own = children.props.onPress;
    return React.cloneElement(children, {
      onPress: (...args: unknown[]) => {
        call(own, ...args);
        setOpen(!open);
      },
    });
  }
  return (
    <Pressable aria-expanded={open} onPress={() => setOpen(!open)} className={className}>
      {textChildren(children)}
    </Pressable>
  );
}

function CollapsibleContent({ className, children }: BoxProps) {
  const { open } = React.useContext(CollapsibleContext);
  if (!open) return null;
  return <View className={cn(className)}>{textChildren(children)}</View>;
}

export { Collapsible, CollapsibleTrigger, CollapsibleContent };
