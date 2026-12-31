/**
 * Native questionnaire: one item visible at a time, radio or checkbox choices, text input,
 * Previous / Skip / Next / Submit. Web uses `@shadcn/react/questionnaire` (a `<form>`); native
 * keeps answers in state and calls `onSubmit(values)` with `{ [itemName]: string | string[] }`.
 */
import { CheckIcon } from "lucide-react-native";
import * as React from "react";
import { Pressable, View } from "react-native";
import { COLOR, Icon, Text, TextClassContext, call, cn, textChildren, type BoxProps } from "../../lib/rn";
import { FieldInput, FieldTarget } from "./field-target.native";
import { Button } from "./button.native";

type Values = Record<string, string | string[]>;

interface RootState {
  names: string[];
  register: (name: string) => () => void;
  current: string | undefined;
  go: (delta: number) => void;
  values: Values;
  setValue: (name: string, value: string | string[]) => void;
  submit: () => void;
}

const RootContext = React.createContext<RootState | null>(null);
const ItemContext = React.createContext<{ name: string; multiple: boolean; required: boolean } | null>(null);

function useRoot() {
  const ctx = React.useContext(RootContext);
  if (!ctx) throw new Error("Questionnaire parts must be inside Questionnaire");
  return ctx;
}

function Questionnaire({
  className,
  children,
  item,
  defaultItem,
  onItemChange,
  onSubmit,
}: BoxProps & { item?: string; defaultItem?: string; onItemChange?: unknown; onSubmit?: unknown }) {
  const [names, setNames] = React.useState<string[]>([]);
  const [inner, setInner] = React.useState<string | undefined>(defaultItem);
  const [values, setValues] = React.useState<Values>({});
  const current = item ?? inner ?? names[0];
  // Stable: items register in an effect that depends on it. A new function per `names` change
  // made every item unregister and register again forever (device: "Maximum update depth exceeded").
  const register = React.useCallback((name: string) => {
    setNames((list) => (list.includes(name) ? list : [...list, name]));
    return () => setNames((list) => list.filter((n) => n !== name));
  }, []);
  const ctx = React.useMemo<RootState>(
    () => ({
      names,
      current,
      values,
      register,
      go: (delta) => {
        const next = names[names.indexOf(current ?? "") + delta];
        if (next === undefined) return;
        setInner(next);
        call(onItemChange, next);
      },
      setValue: (name, value) => setValues((v) => ({ ...v, [name]: value })),
      submit: () => call(onSubmit, values),
    }),
    [names, current, values, register, onItemChange, onSubmit],
  );
  return (
    <RootContext.Provider value={ctx}>
      <View className={cn("w-full min-w-0 flex-col gap-6", className)}>{children}</View>
    </RootContext.Provider>
  );
}

function QuestionnaireProgress({ className, children }: BoxProps) {
  const { names, current } = useRoot();
  const index = Math.max(0, names.indexOf(current ?? ""));
  return (
    <Text className={cn("text-xs font-medium text-muted-foreground", className)}>
      {children ?? `${index + 1} of ${names.length}`}
    </Text>
  );
}

function QuestionnaireItem({
  className,
  children,
  name,
  multiple = false,
  required = false,
}: BoxProps & { name: string; multiple?: boolean; required?: boolean }) {
  const { register, current } = useRoot();
  React.useEffect(() => register(name), [register, name]);
  if (current !== name) return null;
  return (
    <ItemContext.Provider value={{ name, multiple, required }}>
      <View className={cn("min-w-0 flex-col gap-5", className)}>{children}</View>
    </ItemContext.Provider>
  );
}

function QuestionnaireTitle({ className, children }: BoxProps) {
  return <Text className={cn("font-medium", className)}>{children}</Text>;
}

function QuestionnaireDescription({ className, children }: BoxProps) {
  return <Text className={cn("text-muted-foreground", className)}>{children}</Text>;
}

function QuestionnaireChoices({ className, children }: BoxProps) {
  return <View className={cn("min-w-0 gap-3", className)}>{children}</View>;
}

function QuestionnaireChoice({
  className,
  children,
  value,
  disabled,
}: BoxProps & { value: string; disabled?: boolean }) {
  const root = useRoot();
  const item = React.useContext(ItemContext);
  const name = item?.name ?? "";
  const stored = root.values[name];
  const list = Array.isArray(stored) ? stored : stored === undefined ? [] : [stored];
  const checked = list.includes(value);
  const toggle = () => {
    if (item?.multiple) root.setValue(name, checked ? list.filter((v) => v !== value) : [...list, value]);
    else root.setValue(name, value);
  };
  return (
    <Pressable
      role={item?.multiple ? "checkbox" : "radio"}
      aria-checked={checked}
      disabled={disabled}
      onPress={toggle}
      className={cn(
        "min-w-0 flex-row items-start gap-3 rounded-surface border p-4",
        checked ? "border-primary bg-alpha-primary-5" : "border-input",
        disabled && "opacity-50",
        className,
      )}
    >
      <View
        className={cn(
          "mt-0.5 size-4 shrink-0 items-center justify-center border",
          item?.multiple ? "rounded-[4px]" : "rounded-full",
          checked ? "border-primary bg-primary" : "border-input bg-background",
        )}
      >
        {checked &&
          (item?.multiple ? (
            <Icon as={CheckIcon} size={12} color={COLOR.primaryForeground} />
          ) : (
            <View className="size-2 rounded-full bg-primary-foreground" />
          ))}
      </View>
      <View className="min-w-0 flex-1 flex-col gap-1">{textChildren(children)}</View>
    </Pressable>
  );
}

function QuestionnaireChoiceDescription({ className, children }: BoxProps) {
  return <Text className={cn("text-muted-foreground", className)}>{children}</Text>;
}

function QuestionnaireInput({ className, placeholder }: BoxProps & { placeholder?: string }) {
  const root = useRoot();
  const name = React.useContext(ItemContext)?.name ?? "";
  const value = root.values[name];
  return (
    <FieldTarget className={className}>
      <FieldInput
        className={cn(
          "min-h-10 w-full rounded-surface border border-input bg-card px-2.5 py-2 font-sans text-sm text-foreground focus:border-ring",
          className,
        )}
        hitSlop={4}
        placeholder={placeholder}
        placeholderTextColor={COLOR.mutedForeground}
        value={typeof value === "string" ? value : ""}
        onChangeText={(text) => root.setValue(name, text)}
      />
    </FieldTarget>
  );
}

function QuestionnaireError({ className, children }: BoxProps) {
  if (!children) return null;
  return <Text className={cn("mt-2 text-destructive", className)}>{children}</Text>;
}

function QuestionnaireActions({ className, children }: BoxProps) {
  return <View className={cn("flex-row items-center gap-2", className)}>{children}</View>;
}

function useNav() {
  const root = useRoot();
  const index = root.names.indexOf(root.current ?? "");
  return { root, first: index <= 0, last: index === root.names.length - 1 };
}

function QuestionnairePrevious({ className, children }: BoxProps) {
  const { root, first } = useNav();
  if (first) return null;
  return (
    <Button variant="ghost" className={className} onPress={() => root.go(-1)}>
      {children ?? "Back"}
    </Button>
  );
}

function QuestionnaireSkip({ className, children }: BoxProps) {
  const { root, last } = useNav();
  if (last) return null;
  return (
    <Button variant="ghost" className={cn("ml-auto", className)} onPress={() => root.go(1)}>
      {children ?? "Skip"}
    </Button>
  );
}

function QuestionnaireNext({ className, children }: BoxProps) {
  const { root, last } = useNav();
  if (last) return null;
  return (
    <Button className={className} onPress={() => root.go(1)}>
      {children ?? "Next"}
    </Button>
  );
}

function QuestionnaireSubmit({ className, children }: BoxProps) {
  const { root, last } = useNav();
  if (!last) return null;
  return (
    <Button className={className} onPress={root.submit}>
      <TextClassContext.Provider value="text-primary-foreground">
        {textChildren(children ?? "Submit")}
      </TextClassContext.Provider>
    </Button>
  );
}

export {
  Questionnaire,
  QuestionnaireActions,
  QuestionnaireChoice,
  QuestionnaireChoiceDescription,
  QuestionnaireChoices,
  QuestionnaireDescription,
  QuestionnaireError,
  QuestionnaireInput,
  QuestionnaireItem,
  QuestionnaireNext,
  QuestionnairePrevious,
  QuestionnaireProgress,
  QuestionnaireSkip,
  QuestionnaireSubmit,
  QuestionnaireTitle,
};
