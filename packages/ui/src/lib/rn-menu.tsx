/** Shared native menu rows for DropdownMenu, ContextMenu and Menubar (same look as web). */
import { Check, ChevronRight, Circle } from "lucide-react-native";
import * as React from "react";
import { Pressable, View } from "react-native";
import {
  AnchorContent,
  AnchorRoot,
  AnchorTrigger,
  useAnchor,
  type AnchorContentProps,
  type AnchorRootProps,
} from "./rn-popover";
import { COLOR, Text, TextClassContext, call, cn, createBox, textChildren, type BoxProps } from "./rn";

export function MenuRoot(props: AnchorRootProps) {
  return <AnchorRoot {...props} />;
}

/** `render` is the web form (Base UI): the button of the trigger, with its label. `asChild` gives it as the child. */
export function MenuTrigger({ children, className, render }: BoxProps & { render?: React.ReactNode }) {
  return <AnchorTrigger className={className}>{render ?? children}</AnchorTrigger>;
}

export function MenuContent({ className, children, align = "start", ...props }: AnchorContentProps) {
  return (
    <AnchorContent align={align} {...props} className={cn("min-w-32 p-1", className)}>
      <TextClassContext.Provider value="text-popover-foreground">{children}</TextClassContext.Provider>
    </AnchorContent>
  );
}

type ItemProps = BoxProps & {
  inset?: boolean;
  variant?: "default" | "destructive";
  disabled?: boolean;
  onSelect?: unknown;
  onClick?: unknown;
  onPress?: unknown;
  closeOnSelect?: boolean;
};

export function MenuItem({
  className,
  children,
  inset,
  variant = "default",
  disabled,
  onSelect,
  onClick,
  onPress,
  closeOnSelect = true,
}: ItemProps) {
  const { setOpen } = useAnchor();
  return (
    <Pressable
      disabled={Boolean(disabled)}
      onPress={(e) => {
        call(onSelect, e);
        call(onClick, e);
        call(onPress, e);
        if (closeOnSelect) setOpen(false);
      }}
      className={cn(
        "min-h-12 flex-row items-center gap-1.5 rounded-control px-1.5 py-1 active:bg-accent",
        inset && "pl-7",
        Boolean(disabled) && "opacity-50",
        className,
      )}
    >
      <TextClassContext.Provider value={variant === "destructive" ? "text-destructive" : undefined}>
        {textChildren(children)}
      </TextClassContext.Provider>
    </Pressable>
  );
}

export function MenuCheckboxItem({
  className,
  children,
  checked,
  onCheckedChange,
  disabled,
}: ItemProps & { checked?: boolean; onCheckedChange?: unknown }) {
  return (
    <Pressable
      disabled={Boolean(disabled)}
      onPress={() => call(onCheckedChange, !checked)}
      className={cn(
        "min-h-12 flex-row items-center gap-1.5 rounded-control py-1 pl-1.5 pr-8 active:bg-accent",
        className,
      )}
    >
      {textChildren(children)}
      <View className="absolute right-2">{checked ? <Check size={16} color={COLOR.foreground} /> : null}</View>
    </Pressable>
  );
}

const RadioContext = React.createContext<{ value?: string; onValueChange?: unknown }>({});

export function MenuRadioGroup({
  value,
  onValueChange,
  children,
}: BoxProps & { value?: string; onValueChange?: unknown }) {
  return <RadioContext.Provider value={{ value, onValueChange }}>{children}</RadioContext.Provider>;
}

export function MenuRadioItem({ className, children, value, disabled }: ItemProps & { value: string }) {
  const group = React.useContext(RadioContext);
  return (
    <Pressable
      disabled={Boolean(disabled)}
      onPress={() => call(group.onValueChange, value)}
      className={cn(
        "min-h-12 flex-row items-center gap-1.5 rounded-control py-1 pl-1.5 pr-8 active:bg-accent",
        className,
      )}
    >
      {textChildren(children)}
      <View className="absolute right-2">
        {group.value === value ? <Circle size={8} color={COLOR.foreground} fill={COLOR.foreground} /> : null}
      </View>
    </Pressable>
  );
}

export function MenuLabel({ className, children, inset }: BoxProps & { inset?: boolean }) {
  return (
    <Text className={cn("px-1.5 py-1 text-xs font-medium text-muted-foreground", inset && "pl-7", className)}>
      {children}
    </Text>
  );
}

export const MenuSeparator = createBox("-mx-1 my-1 h-px bg-border");
export const MenuGroup = createBox("");

export function MenuShortcut({ className, children }: BoxProps) {
  return <Text className={cn("ml-auto text-xs text-muted-foreground", className)}>{children}</Text>;
}

/** Submenus open inline on touch screens (no hover). */
const SubContext = React.createContext<{ open: boolean; setOpen: (open: boolean) => void }>({
  open: false,
  setOpen: () => {},
});

export function MenuSub({ children }: BoxProps) {
  const [open, setOpen] = React.useState(false);
  return <SubContext.Provider value={{ open, setOpen }}>{children}</SubContext.Provider>;
}

export function MenuSubTrigger({ className, children, inset }: BoxProps & { inset?: boolean }) {
  const sub = React.useContext(SubContext);
  return (
    <Pressable
      onPress={() => sub.setOpen(!sub.open)}
      className={cn(
        "min-h-12 flex-row items-center gap-1.5 rounded-control px-1.5 py-1 active:bg-accent",
        inset && "pl-7",
        className,
      )}
    >
      {textChildren(children)}
      <View className="ml-auto">
        <ChevronRight size={16} color={COLOR.foreground} />
      </View>
    </Pressable>
  );
}

export function MenuSubContent({ className, children }: BoxProps) {
  const sub = React.useContext(SubContext);
  if (!sub.open) return null;
  return <View className={cn("ml-3 border-l border-border pl-1", className)}>{children}</View>;
}

export function Passthrough({ children }: BoxProps) {
  return <>{children}</>;
}
