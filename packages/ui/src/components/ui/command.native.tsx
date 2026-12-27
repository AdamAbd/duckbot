import { Check, Search } from "lucide-react-native";
import * as React from "react";
import { Pressable, ScrollView, TextInput, View } from "react-native";
import { COLOR, Text, call, cn, createBox, textChildren, type BoxProps } from "../../lib/rn";
import { Dialog, DialogContent } from "./dialog.native";

interface CommandState {
  search: string;
  setSearch: (s: string) => void;
  visible: Set<string>;
  report: (id: string, shown: boolean) => void;
}
const CommandContext = React.createContext<CommandState | null>(null);

function textOf(node: React.ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join(" ");
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) return textOf(node.props.children);
  return "";
}

/** cmdk-like search list: items filter by their text or `value`; `CommandEmpty` shows when none match. */
function Command({ className, children, shouldFilter = true }: BoxProps & { shouldFilter?: boolean }) {
  const [search, setSearch] = React.useState("");
  const [visible, setVisible] = React.useState(() => new Set<string>());
  const state = React.useMemo<CommandState>(
    () => ({
      search: shouldFilter ? search : "",
      setSearch,
      visible,
      report: (id, shown) =>
        setVisible((prev) => {
          if (prev.has(id) === shown) return prev;
          const next = new Set(prev);
          if (shown) next.add(id);
          else next.delete(id);
          return next;
        }),
    }),
    [search, shouldFilter, visible],
  );
  return (
    <CommandContext.Provider value={state}>
      <View className={cn("w-full overflow-hidden rounded-surface bg-popover p-1", className)}>{children}</View>
    </CommandContext.Provider>
  );
}

function CommandDialog({
  children,
  open,
  onOpenChange,
  className,
}: BoxProps & { open?: boolean; onOpenChange?: (o: boolean) => void; title?: string; description?: string }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={cn("overflow-hidden p-0", className)} showCloseButton={false}>
        <Command>{children}</Command>
      </DialogContent>
    </Dialog>
  );
}

function CommandInput({
  className,
  placeholder,
  value,
  onValueChange,
}: BoxProps & { placeholder?: string; value?: string; onValueChange?: unknown }) {
  const ctx = React.useContext(CommandContext);
  return (
    <View className="p-1 pb-0">
      <View className="h-8 flex-row items-center gap-2 rounded-control border border-input bg-card px-2">
        <Search size={16} color={COLOR.mutedForeground} />
        <TextInput
          value={value ?? ctx?.search}
          placeholder={placeholder}
          placeholderTextColor={COLOR.mutedForeground}
          autoCapitalize="none"
          onChangeText={(v) => {
            ctx?.setSearch(v);
            call(onValueChange, v);
          }}
          className={cn("h-full flex-1 py-0 font-sans text-[14px] text-foreground", className)}
        />
      </View>
    </View>
  );
}

function CommandList({ className, children }: BoxProps) {
  return (
    <ScrollView keyboardShouldPersistTaps="handled" className={cn("max-h-72", className)}>
      {children}
    </ScrollView>
  );
}

function CommandEmpty({ className, children }: BoxProps) {
  const ctx = React.useContext(CommandContext);
  if (!ctx || ctx.visible.size > 0) return null;
  return (
    <View className={cn("py-6", className)}>{textChildren(children, "text-center text-sm text-muted-foreground")}</View>
  );
}

function CommandGroup({ className, children, heading }: BoxProps & { heading?: React.ReactNode }) {
  return (
    <View className={cn("p-1", className)}>
      {heading ? <Text className="px-2 py-1.5 text-xs font-medium text-muted-foreground">{heading}</Text> : null}
      {children}
    </View>
  );
}

function CommandItem({
  className,
  children,
  value,
  keywords,
  onSelect,
  disabled,
  "data-checked": checked,
}: BoxProps & {
  value?: string;
  keywords?: string[];
  onSelect?: unknown;
  disabled?: boolean;
  "data-checked"?: boolean;
}) {
  const ctx = React.useContext(CommandContext);
  const id = React.useId();
  const text = `${value ?? ""} ${textOf(children)} ${(keywords ?? []).join(" ")}`.toLowerCase();
  const shown = !ctx?.search || text.includes(ctx.search.toLowerCase());
  React.useEffect(() => {
    ctx?.report(id, shown);
    return () => ctx?.report(id, false);
  }, [shown]);
  if (!shown) return null;
  return (
    <Pressable
      disabled={Boolean(disabled)}
      onPress={() => call(onSelect, value ?? textOf(children))}
      className={cn(
        "min-h-9 flex-row items-center gap-2 rounded-control px-2 py-1.5 active:bg-muted",
        Boolean(disabled) && "opacity-50",
        className,
      )}
    >
      {textChildren(children)}
      {checked ? (
        <View className="ml-auto">
          <Check size={16} color={COLOR.foreground} />
        </View>
      ) : null}
    </Pressable>
  );
}

function CommandShortcut({ className, children }: BoxProps) {
  return <Text className={cn("ml-auto text-xs text-muted-foreground", className)}>{children}</Text>;
}
const CommandSeparator = createBox("-mx-1 h-px bg-border");

export {
  Command,
  CommandDialog,
  CommandInput,
  CommandList,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandShortcut,
  CommandSeparator,
};
