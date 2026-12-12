import * as React from "react";
import { Pressable, View } from "react-native";
import { TextClassContext, call, cn, textChildren, type BoxProps } from "../../lib/rn";
import { toggleVariants } from "./toggle.native";

interface GroupState {
  isOn: (v: string) => boolean;
  toggle: (v: string) => void;
  variant?: "default" | "outline";
  size?: "default" | "sm" | "lg";
}
const GroupContext = React.createContext<GroupState>({ isOn: () => false, toggle: () => {} });

function ToggleGroup({
  className,
  children,
  type = "single",
  value,
  defaultValue,
  onValueChange,
  variant,
  size,
}: BoxProps & {
  type?: "single" | "multiple";
  value?: string | string[];
  defaultValue?: string | string[];
  onValueChange?: unknown;
  variant?: "default" | "outline";
  size?: "default" | "sm" | "lg";
}) {
  const toList = (v: unknown) => (Array.isArray(v) ? (v as string[]) : typeof v === "string" && v ? [v] : []);
  const [inner, setInner] = React.useState<string[]>(toList(defaultValue));
  const current = value === undefined ? inner : toList(value);
  const state: GroupState = {
    isOn: (v) => current.includes(v),
    toggle: (v) => {
      const next =
        type === "single"
          ? current.includes(v)
            ? []
            : [v]
          : current.includes(v)
            ? current.filter((x) => x !== v)
            : [...current, v];
      setInner(next);
      call(onValueChange, type === "single" ? (next[0] ?? "") : next);
    },
    variant,
    size,
  };
  return (
    <GroupContext.Provider value={state}>
      <View role="group" className={cn("flex-row items-center gap-1 self-start rounded-control", className)}>
        {children}
      </View>
    </GroupContext.Provider>
  );
}

function ToggleGroupItem({ className, children, value, disabled }: BoxProps & { value: string; disabled?: boolean }) {
  const group = React.useContext(GroupContext);
  const on = group.isOn(value);
  return (
    <TextClassContext.Provider value="text-sm font-medium">
      <Pressable
        aria-pressed={on}
        disabled={Boolean(disabled)}
        onPress={() => group.toggle(value)}
        className={cn(toggleVariants({ variant: group.variant, size: group.size }), on && "bg-muted", className)}
      >
        {textChildren(children)}
      </Pressable>
    </TextClassContext.Provider>
  );
}

export { ToggleGroup, ToggleGroupItem };
