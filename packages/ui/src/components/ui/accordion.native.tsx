import { ChevronDown, ChevronUp } from "lucide-react-native";
import * as React from "react";
import { Pressable, View } from "react-native";
import { COLOR, call, cn, textChildren, type BoxProps } from "../../lib/rn";

interface AccordionState {
  isOpen: (v: string) => boolean;
  toggle: (v: string) => void;
}
const AccordionContext = React.createContext<AccordionState>({ isOpen: () => false, toggle: () => {} });
const ItemContext = React.createContext("");

function Accordion({
  className,
  children,
  type = "single",
  value,
  defaultValue,
  onValueChange,
  collapsible = true,
}: BoxProps & {
  type?: "single" | "multiple";
  value?: string | string[];
  defaultValue?: string | string[];
  onValueChange?: unknown;
  collapsible?: boolean;
}) {
  const toList = (v: unknown) => (Array.isArray(v) ? (v as string[]) : typeof v === "string" && v ? [v] : []);
  const [inner, setInner] = React.useState<string[]>(toList(defaultValue));
  const current = value === undefined ? inner : toList(value);
  const state: AccordionState = {
    isOpen: (v) => current.includes(v),
    toggle: (v) => {
      const open = current.includes(v);
      const next =
        type === "single"
          ? open
            ? collapsible
              ? []
              : current
            : [v]
          : open
            ? current.filter((x) => x !== v)
            : [...current, v];
      setInner(next);
      call(onValueChange, type === "single" ? (next[0] ?? "") : next);
    },
  };
  return (
    <AccordionContext.Provider value={state}>
      <View className={cn("w-full", className)}>{children}</View>
    </AccordionContext.Provider>
  );
}

function AccordionItem({ className, children, value }: BoxProps & { value: string }) {
  return (
    <ItemContext.Provider value={value}>
      <View className={cn("border-b border-border", className)}>{children}</View>
    </ItemContext.Provider>
  );
}

function AccordionTrigger({ className, children }: BoxProps) {
  const acc = React.useContext(AccordionContext);
  const value = React.useContext(ItemContext);
  const open = acc.isOpen(value);
  return (
    <Pressable
      aria-expanded={open}
      onPress={() => acc.toggle(value)}
      className={cn("flex-row items-start justify-between gap-2 py-2.5", className)}
    >
      <View className="flex-1">{textChildren(children, "text-sm font-medium")}</View>
      {open ? (
        <ChevronUp size={16} color={COLOR.mutedForeground} />
      ) : (
        <ChevronDown size={16} color={COLOR.mutedForeground} />
      )}
    </Pressable>
  );
}

function AccordionContent({ className, children }: BoxProps) {
  const acc = React.useContext(AccordionContext);
  const value = React.useContext(ItemContext);
  if (!acc.isOpen(value)) return null;
  return <View className={cn("pb-2.5", className)}>{textChildren(children)}</View>;
}

export { Accordion, AccordionItem, AccordionTrigger, AccordionContent };
