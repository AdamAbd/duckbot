import { Check, ChevronDown } from "lucide-react-native";
import * as React from "react";
import { Pressable, ScrollView, View, useWindowDimensions } from "react-native";
import { AnchorContent, AnchorRoot, AnchorTrigger, useAnchor, type AnchorContentProps } from "../../lib/rn-popover";
import {
  COLOR,
  Text,
  TextClassContext,
  call,
  isInvalid,
  cn,
  createBox,
  textChildren,
  type BoxProps,
} from "../../lib/rn";

/** Visible height 32 or 28, touch area 48 dp. */
const TOUCH = { default: { top: 8, bottom: 8 }, sm: { top: 10, bottom: 10 } };

interface SelectState {
  value: string;
  onValueChange: (value: string) => void;
  labels: Map<string, React.ReactNode>;
  register: (value: string, label: React.ReactNode) => void;
}
const SelectContext = React.createContext<SelectState | null>(null);
const useSelect = () => {
  const ctx = React.useContext(SelectContext);
  if (!ctx) throw new Error("Select parts need <Select>");
  return ctx;
};

/** Radix-like API: `value` / `defaultValue` / `onValueChange` with string values. */
function Select({
  value,
  defaultValue,
  onValueChange,
  open,
  defaultOpen,
  onOpenChange,
  children,
}: BoxProps & {
  value?: string;
  defaultValue?: string;
  onValueChange?: unknown;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const [inner, setInner] = React.useState(defaultValue ?? "");
  const [labels, setLabels] = React.useState(() => new Map<string, React.ReactNode>());
  const current = typeof value === "string" ? value : inner;
  // Stable (items call it from an effect): a new function per `labels` change re-ran every item's
  // effect, and an element label (`children`) is never `===` the stored one, so it never settled.
  const register = React.useCallback(
    (v: string, label: React.ReactNode) =>
      setLabels((prev) => {
        if (prev.get(v) === label) return prev;
        const next = new Map(prev);
        next.set(v, label);
        return next;
      }),
    [],
  );
  const state = React.useMemo<SelectState>(
    () => ({
      value: current,
      onValueChange: (next) => {
        setInner(next);
        call(onValueChange, next);
      },
      labels,
      register,
    }),
    [current, labels, register, onValueChange],
  );
  return (
    <SelectContext.Provider value={state}>
      <AnchorRoot open={open} defaultOpen={defaultOpen} onOpenChange={onOpenChange}>
        {children}
      </AnchorRoot>
    </SelectContext.Provider>
  );
}

function SelectTrigger({
  plain,
  className,
  children,
  size = "default",
  disabled,
  ...props
}: BoxProps & { plain?: boolean | undefined; size?: "default" | "sm" }) {
  const invalid = isInvalid(props);
  return (
    <AnchorTrigger
      accessibilityLabel={props["aria-label"]}
      disabled={Boolean(disabled)}
      hitSlop={plain ? undefined : TOUCH[size]}
      className={cn(
        "active:opacity-80",
        plain && "min-w-12 flex-1 focus:ring-2 focus:ring-ring",
        className?.split(" ").includes("w-fit") && "max-w-full self-start",
      )}
    >
      <View
        className={cn(
          "flex-row items-center justify-between gap-1.5 rounded-control border border-input bg-raised py-0 pl-2.5 pr-2 shadow-solid-raised",
          size === "sm" ? "min-h-7" : "min-h-8",
          invalid && "border-destructive",
          Boolean(disabled) && "opacity-50",
          className,
        )}
      >
        {children}
        {plain ? null : <ChevronDown size={16} color={COLOR.mutedForeground} />}
      </View>
    </AnchorTrigger>
  );
}

function SelectValue({ className, placeholder }: BoxProps & { placeholder?: string }) {
  const { value, labels } = useSelect();
  const label = labels.get(value);
  if (!value || label === undefined)
    return <Text className={cn("text-muted-foreground", className)}>{placeholder ?? ""}</Text>;
  return typeof label === "string" ? (
    <Text className={cn("shrink", className)} numberOfLines={1}>
      {label}
    </Text>
  ) : (
    <>{textChildren(label, "shrink")}</>
  );
}

/** Items stay mounted (hidden) while closed so `SelectValue` knows every label. */
function SelectContent({ className, children, ...props }: AnchorContentProps & { position?: string }) {
  const { open } = useAnchor();
  const { height } = useWindowDimensions();
  return (
    <>
      {open ? null : <View style={{ display: "none" }}>{children}</View>}
      <AnchorContent align="start" matchWidth {...props} className={cn("max-h-80 min-w-36 p-1", className)}>
        <ScrollView nestedScrollEnabled style={{ maxHeight: Math.min(300, height * 0.42) }}>
          <TextClassContext.Provider value="text-popover-foreground">{children}</TextClassContext.Provider>
        </ScrollView>
      </AnchorContent>
    </>
  );
}

const SelectGroup = createBox("p-1");
function SelectLabel({ className, children }: BoxProps) {
  return <Text className={cn("px-1.5 py-1 text-xs text-muted-foreground", className)}>{children}</Text>;
}

/** `label` (native extra) is what the trigger shows when the item has icons next to its text. */
function SelectItem({
  className,
  children,
  value,
  disabled,
  label,
}: BoxProps & { value: string; disabled?: boolean; label?: string }) {
  const { value: selected, onValueChange, register } = useSelect();
  const anchor = useAnchor();
  React.useEffect(() => register(value, label ?? children), [register, value, label, children]);
  return (
    <Pressable
      role="option"
      aria-selected={selected === value}
      disabled={Boolean(disabled)}
      onPress={() => {
        onValueChange(value);
        anchor.setOpen(false);
      }}
      className={cn(
        "min-h-12 w-full flex-row items-center gap-1.5 rounded-control py-1 pl-2.5 pr-8 active:bg-accent",
        selected === value && "bg-track",
        className,
      )}
    >
      {textChildren(children, "shrink")}
      <View className="absolute right-2">
        {selected === value ? <Check size={16} color={COLOR.foreground} /> : null}
      </View>
    </Pressable>
  );
}

const SelectSeparator = createBox("-mx-1 my-1 h-px bg-border");
function SelectScrollUpButton() {
  return null;
}
function SelectScrollDownButton() {
  return null;
}

export {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectScrollDownButton,
  SelectScrollUpButton,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
};
