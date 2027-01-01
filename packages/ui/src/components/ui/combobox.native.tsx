import { Check, ChevronDown, Search, X } from "lucide-react-native";
import * as React from "react";
import { Pressable, ScrollView, TextInput, View } from "react-native";
import { AnchorContent, AnchorRoot, useAnchor, type AnchorContentProps } from "../../lib/rn-popover";
import { COLOR, Text, call, isInvalid, cn, createBox, textChildren, type BoxProps } from "../../lib/rn";
import { Drawer, DrawerContent, DrawerTitle } from "./drawer.native";
import { FieldInput, FieldTarget, fieldFace } from "./field-target.native";

interface ComboState {
  items: readonly unknown[];
  filtered: readonly unknown[];
  query: string;
  setQuery: (q: string) => void;
  multiple: boolean;
  selected: unknown[];
  toggle: (item: unknown) => void;
  label: (item: unknown) => string;
}
const ComboContext = React.createContext<ComboState | null>(null);
/** An input inside the list keeps the list at its trigger and does not open it. */
const InContentContext = React.createContext(false);
const useCombo = () => {
  const ctx = React.useContext(ComboContext);
  if (!ctx) throw new Error("Combobox parts need <Combobox>");
  return ctx;
};

/** Base UI-like API: `items`, `value` / `onValueChange`, `multiple`, `itemToStringLabel`. */
function Combobox({
  children,
  items = [],
  value,
  defaultValue,
  onValueChange,
  multiple = false,
  itemToStringLabel,
  filter,
  open,
  onOpenChange,
}: BoxProps & {
  items?: readonly unknown[];
  value?: unknown;
  defaultValue?: unknown;
  onValueChange?: unknown;
  multiple?: boolean;
  // Methods: a caller can name the type of its items.
  itemToStringLabel?(item: unknown): string;
  filter?(item: unknown, query: string): boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const label = React.useCallback(
    (item: unknown) =>
      itemToStringLabel
        ? itemToStringLabel(item)
        : typeof item === "object" && item && "label" in item
          ? String((item as { label: unknown }).label)
          : typeof item === "string" || typeof item === "number"
            ? String(item)
            : "",
    [itemToStringLabel],
  );
  const toList = (v: unknown) => (Array.isArray(v) ? v : v === undefined || v === null ? [] : [v]);
  const [inner, setInner] = React.useState<unknown[]>(toList(defaultValue));
  const [query, setQuery] = React.useState("");
  const selected = value === undefined ? inner : toList(value);
  const filtered = items.filter((i) =>
    filter ? filter(i, query) : label(i).toLowerCase().includes(query.toLowerCase()),
  );
  const state: ComboState = {
    items,
    filtered,
    query,
    setQuery,
    multiple,
    selected,
    label,
    toggle: (item) => {
      const next = multiple
        ? selected.includes(item)
          ? selected.filter((s) => s !== item)
          : [...selected, item]
        : [item];
      setInner(next);
      call(onValueChange, multiple ? next : item);
      if (!multiple) setQuery("");
    },
  };
  return (
    <ComboContext.Provider value={state}>
      <AnchorRoot open={open} onOpenChange={onOpenChange}>
        {children}
      </AnchorRoot>
    </ComboContext.Provider>
  );
}

function ComboboxInput({
  className,
  placeholder,
  disabled,
  showTrigger = true,
  children,
  ...props
}: BoxProps & { placeholder?: string; disabled?: boolean; showTrigger?: boolean; showClear?: boolean }) {
  const ctx = useCombo();
  const anchor = useAnchor();
  const inContent = React.useContext(InContentContext);
  const invalid = isInvalid(props);
  const current = !ctx.multiple && ctx.selected[0] !== undefined ? ctx.label(ctx.selected[0]) : "";
  return (
    <FieldTarget className={className} disabled={Boolean(disabled)}>
      <View
        ref={inContent ? undefined : anchor.triggerRef}
        collapsable={false}
        className={cn(
          "h-10 flex-row items-center rounded-surface border border-input bg-card pl-2.5 pr-1",
          inContent && "rounded-full bg-track",
          anchor.open && !inContent && "border-ring",
          invalid && "border-destructive",
          disabled && "opacity-50",
          fieldFace(className),
        )}
      >
        {inContent ? <Search size={16} color={COLOR.mutedForeground} /> : null}
        <FieldInput
          editable={!disabled}
          value={anchor.open ? ctx.query : current || ctx.query}
          placeholder={placeholder}
          placeholderTextColor={COLOR.mutedForeground}
          aria-label={typeof props["aria-label"] === "string" ? props["aria-label"] : undefined}
          onFocus={inContent ? undefined : () => anchor.setOpen(true)}
          onChangeText={(q) => {
            ctx.setQuery(q);
            if (!anchor.open) anchor.setOpen(true);
          }}
          hitSlop={5}
          className={cn("h-full flex-1 py-0 font-sans text-[14px] text-foreground", inContent && "pl-2")}
        />
        {showTrigger ? (
          <Pressable
            disabled={Boolean(disabled)}
            hitSlop={12}
            onPress={() => anchor.setOpen(!anchor.open)}
            className="size-6 items-center justify-center active:opacity-50"
          >
            <ChevronDown size={16} color={COLOR.mutedForeground} />
          </Pressable>
        ) : null}
        {children}
      </View>
    </FieldTarget>
  );
}

function ComboboxTrigger({ className, children, disabled, ...props }: BoxProps & { disabled?: boolean }) {
  const anchor = useAnchor();
  return (
    <Pressable
      ref={anchor.triggerRef}
      role="button"
      aria-label={typeof props["aria-label"] === "string" ? props["aria-label"] : undefined}
      disabled={Boolean(disabled)}
      hitSlop={10}
      onPress={() => anchor.setOpen(!anchor.open)}
      className={cn("flex-row items-center gap-1", className)}
    >
      {textChildren(children)}
      <ChevronDown size={16} color={COLOR.mutedForeground} />
    </Pressable>
  );
}

function ComboboxValue({ children, placeholder }: BoxProps & { placeholder?: string }) {
  const ctx = useCombo();
  if (typeof children === "function")
    return (children as (v: unknown) => React.ReactNode)(ctx.multiple ? ctx.selected : ctx.selected[0]);
  const text = ctx.selected.map(ctx.label).join(", ");
  return <Text className={text ? undefined : "text-muted-foreground"}>{text || placeholder || ""}</Text>;
}

function ComboboxContent({ className, children, ...props }: AnchorContentProps) {
  const anchor = useAnchor();
  const title = props["drawerTitle"];
  if (typeof title === "string") {
    const parts = React.Children.toArray(children);
    const search = parts.find((part) => React.isValidElement(part) && part.type === ComboboxInput);
    return (
      <Drawer open={anchor.open} onOpenChange={anchor.setOpen}>
        <DrawerContent className="px-4">
          <DrawerTitle className="pt-4 pb-2 font-semibold">{title}</DrawerTitle>
          <InContentContext.Provider value>
            <View className="max-h-72 shrink">{parts.filter((part) => part !== search)}</View>
            <View className="py-3">{search}</View>
          </InContentContext.Provider>
        </DrawerContent>
      </Drawer>
    );
  }
  return (
    <AnchorContent
      align="start"
      // A width of its own wins.
      matchWidth={!/(^|\s)w-/.test(className ?? "")}
      {...props}
      className={cn("max-h-72 p-1", className)}
    >
      <InContentContext.Provider value>{children}</InContentContext.Provider>
    </AnchorContent>
  );
}

/** Render prop children get each filtered item, like Base UI. */
function ComboboxList({
  className,
  children,
}: {
  className?: string;
  children?: React.ReactNode | ((item: never, index: number) => React.ReactNode);
}) {
  const ctx = useCombo();
  const content = typeof children === "function" ? ctx.filtered.map((item, i) => children(item as never, i)) : children;
  return (
    <ScrollView keyboardShouldPersistTaps="handled" className={className}>
      {content}
    </ScrollView>
  );
}

function ComboboxCollection({ children }: BoxProps) {
  const ctx = useCombo();
  return (
    <>
      {typeof children === "function"
        ? ctx.filtered.map((item, i) => (children as (item: unknown, i: number) => React.ReactNode)(item, i))
        : children}
    </>
  );
}

function ComboboxItem({ className, children, value, disabled }: BoxProps & { value: unknown; disabled?: boolean }) {
  const ctx = useCombo();
  const anchor = useAnchor();
  const on = ctx.selected.includes(value);
  return (
    <Pressable
      disabled={Boolean(disabled)}
      onPress={() => {
        ctx.toggle(value);
        if (!ctx.multiple) anchor.setOpen(false);
      }}
      className={cn(
        "min-h-12 w-full flex-row items-center gap-2 rounded-control py-1 pl-1.5 pr-8 active:bg-accent",
        className,
      )}
    >
      {textChildren(children ?? ctx.label(value))}
      <View className="absolute right-2">{on ? <Check size={16} color={COLOR.foreground} /> : null}</View>
    </Pressable>
  );
}

const ComboboxGroup = createBox("");
function ComboboxLabel({ className, children }: BoxProps) {
  return <Text className={cn("px-2 py-1.5 text-xs text-muted-foreground", className)}>{children}</Text>;
}
function ComboboxEmpty({ className, children }: BoxProps) {
  const ctx = useCombo();
  if (ctx.filtered.length > 0) return null;
  return (
    <View className={cn("py-2", className)}>{textChildren(children, "text-center text-sm text-muted-foreground")}</View>
  );
}
const ComboboxSeparator = createBox("-mx-1 my-1 h-px bg-border");
const ComboboxChips = createBox(
  "min-h-8 flex-row flex-wrap items-center gap-1 rounded-surface border border-input bg-card px-1 py-1",
);
function ComboboxChip({
  className,
  children,
  showRemove = true,
  value,
}: BoxProps & { showRemove?: boolean; value?: unknown }) {
  const ctx = React.useContext(ComboContext);
  return (
    <View className={cn("h-[21px] flex-row items-center gap-1 rounded-control bg-muted px-1.5", className)}>
      {textChildren(children, "text-xs font-medium")}
      {showRemove && ctx && value !== undefined ? (
        <Pressable accessibilityLabel="Remove" hitSlop={6} onPress={() => ctx.toggle(value)}>
          <X size={12} color={COLOR.foreground} />
        </Pressable>
      ) : null}
    </View>
  );
}
function ComboboxChipsInput({ className, placeholder }: BoxProps & { placeholder?: string }) {
  const ctx = useCombo();
  const anchor = useAnchor();
  return (
    <TextInput
      ref={anchor.triggerRef as never}
      value={ctx.query}
      placeholder={placeholder}
      placeholderTextColor={COLOR.mutedForeground}
      onFocus={() => anchor.setOpen(true)}
      onChangeText={ctx.setQuery}
      className={cn("min-w-16 flex-1 py-0 font-sans text-[14px] text-foreground", className)}
    />
  );
}
function useComboboxAnchor() {
  return React.useRef<React.ComponentRef<typeof View>>(null);
}

export {
  Combobox,
  ComboboxInput,
  ComboboxContent,
  ComboboxList,
  ComboboxItem,
  ComboboxGroup,
  ComboboxLabel,
  ComboboxCollection,
  ComboboxEmpty,
  ComboboxSeparator,
  ComboboxChips,
  ComboboxChip,
  ComboboxChipsInput,
  ComboboxTrigger,
  ComboboxValue,
  useComboboxAnchor,
};
