import * as React from "react";
import { Pressable, View } from "react-native";
import { TextClassContext, call, cn, textChildren, type BoxProps } from "../../lib/rn";
import { TOGGLE_SLOP, toggleVariants } from "./toggle.native";

interface GroupState {
  isOn: (v: string) => boolean;
  toggle: (v: string) => void;
  variant?: "default" | "outline" | "track";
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
  variant?: "default" | "outline" | "track";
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
      <View
        role="group"
        className={cn(
          "flex-row items-center gap-1 self-start rounded-control",
          variant === "track" && "h-8 gap-0 bg-track p-[3px] shadow-solid-inset",
          className,
        )}
      >
        {children}
      </View>
    </GroupContext.Provider>
  );
}

function ToggleGroupItem({
  className,
  children,
  value,
  disabled,
  "aria-label": label,
}: BoxProps & { value: string; disabled?: boolean; "aria-label"?: string }) {
  const group = React.useContext(GroupContext);
  const on = group.isOn(value);
  const track = group.variant === "track";
  const slop = track ? 11 : TOGGLE_SLOP[group.size ?? "default"];
  return (
    <TextClassContext.Provider value={cn("text-sm font-medium", track && !on && "text-muted-foreground")}>
      <Pressable
        aria-pressed={on}
        aria-label={label}
        disabled={Boolean(disabled)}
        hitSlop={{ top: slop, bottom: slop }}
        onPress={() => group.toggle(value)}
        className={cn(
          toggleVariants({ variant: group.variant, size: group.size }),
          track && "h-full px-3 active:bg-transparent",
          on && (track ? "border-border bg-raised-active shadow-solid-raised" : "bg-muted"),
          Boolean(disabled) && "opacity-50",
          className,
        )}
      >
        {textChildren(children)}
      </Pressable>
    </TextClassContext.Provider>
  );
}

export { ToggleGroup, ToggleGroupItem };
