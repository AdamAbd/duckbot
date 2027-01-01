/**
 * Native anchored overlay for Popover, DropdownMenu, Select, Tooltip and Combobox.
 * Content renders in a transparent `Modal`, so it sits above sheets and
 * dialogs too, and the Android back button closes it. Position: below the trigger (flips above
 * when there is no room), aligned start / center / end, clamped to the safe area with 8 px margins.
 */
import * as React from "react";
import { Modal, Pressable, View, useWindowDimensions, type LayoutRectangle, type PressableProps } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { call, cn, type BoxProps } from "./rn";

interface AnchorState {
  open: boolean;
  setOpen: (open: boolean) => void;
  anchor: LayoutRectangle | null;
  triggerRef: React.RefObject<React.ComponentRef<typeof View> | null>;
  measure: () => Promise<void>;
}

export const AnchorContext = React.createContext<AnchorState | null>(null);

export function useAnchor(): AnchorState {
  const ctx = React.useContext(AnchorContext);
  if (!ctx) throw new Error("Anchored content needs its Root");
  return ctx;
}

export interface AnchorRootProps {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  children?: React.ReactNode;
  [prop: string]: unknown;
}

export function AnchorRoot({ open, defaultOpen, onOpenChange, children }: AnchorRootProps) {
  const [inner, setInner] = React.useState(Boolean(defaultOpen));
  const [anchor, setAnchor] = React.useState<LayoutRectangle | null>(null);
  const triggerRef = React.useRef<React.ComponentRef<typeof View>>(null);
  const current = typeof open === "boolean" ? open : inner;
  const measure = React.useCallback(
    () =>
      new Promise<void>((resolve) => {
        const node = triggerRef.current;
        if (!node) return resolve();
        node.measureInWindow((x, y, width, height) => {
          setAnchor({ x, y, width, height });
          resolve();
        });
      }),
    [],
  );
  const setOpen = React.useCallback(
    (next: boolean) => {
      const apply = () => {
        setInner(next);
        call(onOpenChange, next);
      };
      if (next) void measure().then(apply);
      else apply();
    },
    [measure, onOpenChange],
  );
  // A controlled open from outside still needs the trigger position.
  React.useEffect(() => {
    if (current) void measure();
  }, [current, measure]);
  const value = React.useMemo(
    () => ({ open: current, setOpen, anchor, triggerRef, measure }),
    [current, setOpen, anchor, measure],
  );
  return <AnchorContext.Provider value={value}>{children}</AnchorContext.Provider>;
}

/** Measured trigger. A single element child (Button) gets the toggle as `onPress`. */
export function AnchorTrigger({
  children,
  className,
  mode = "toggle",
  disabled,
  hitSlop,
  accessibilityLabel,
}: BoxProps & { mode?: "toggle" | "long-press"; disabled?: boolean; hitSlop?: PressableProps["hitSlop"] }) {
  const { open, setOpen, triggerRef } = useAnchor();
  const toggle = () => setOpen(!open);
  let content: React.ReactNode = children;
  // A pressable child owns the touch (an outer Pressable never sees it), so hand it the handler.
  if (React.isValidElement<{ onPress?: unknown; onLongPress?: unknown }>(children) && children.type !== View) {
    const own = mode === "toggle" ? children.props.onPress : children.props.onLongPress;
    content = React.cloneElement(children, {
      [mode === "toggle" ? "onPress" : "onLongPress"]: (...args: unknown[]) => {
        call(own, ...args);
        if (mode === "toggle") toggle();
        else setOpen(true);
      },
    });
    return (
      <View ref={triggerRef} collapsable={false} className={cn("self-start", className)}>
        {content}
      </View>
    );
  }
  return (
    <Pressable
      ref={triggerRef}
      collapsable={false}
      disabled={disabled}
      role={typeof accessibilityLabel === "string" ? "button" : undefined}
      accessibilityLabel={typeof accessibilityLabel === "string" ? accessibilityLabel : undefined}
      hitSlop={hitSlop}
      className={className}
      onPress={mode === "toggle" ? toggle : undefined}
      onLongPress={mode === "long-press" ? () => setOpen(true) : undefined}
    >
      {content}
    </Pressable>
  );
}

export interface AnchorContentProps extends BoxProps {
  side?: "top" | "bottom" | "left" | "right";
  align?: "start" | "center" | "end";
  sideOffset?: number;
  /** Match the trigger width (Select, Combobox). */
  matchWidth?: boolean;
}

export function AnchorContent({
  className,
  children,
  side = "bottom",
  align = "center",
  sideOffset = 4,
  matchWidth = false,
}: AnchorContentProps) {
  const { open, setOpen, anchor } = useAnchor();
  const window = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [size, setSize] = React.useState<{ width: number; height: number } | null>(null);
  if (!open) return null;
  const a = anchor ?? { x: window.width / 2, y: window.height / 2, width: 0, height: 0 };
  const w = size?.width ?? 0;
  const h = size?.height ?? 0;
  const below = a.y + a.height + sideOffset;
  const above = a.y - sideOffset - h;
  const min = insets.top + 8;
  const max = window.height - insets.bottom - 8;
  const top = side === "top" ? (above >= min ? above : below) : below + h <= max || above < min ? below : above;
  const rawLeft = align === "start" ? a.x : align === "end" ? a.x + a.width - w : a.x + a.width / 2 - w / 2;
  const left = Math.max(8, Math.min(rawLeft, window.width - w - 8));
  return (
    <Modal
      visible
      transparent
      statusBarTranslucent
      navigationBarTranslucent
      animationType="fade"
      onRequestClose={() => setOpen(false)}
    >
      <Pressable accessibilityLabel="Close" className="absolute inset-0" onPress={() => setOpen(false)} />
      <View
        onLayout={(e) => setSize({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}
        style={{
          position: "absolute",
          top: Math.max(min, Math.min(top, max - h)),
          left,
          opacity: size ? 1 : 0,
          ...(matchWidth ? { width: Math.max(a.width, 160) } : null),
          maxWidth: window.width - 16,
        }}
        className={cn("rounded-surface border border-border bg-popover shadow-solid-menu", className)}
      >
        {children}
      </View>
    </Modal>
  );
}
