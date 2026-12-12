import { View, type ViewProps } from "react-native";
import { Text, TextClassContext, cn, createBox, createText, textChildren, type BoxProps } from "../../lib/rn";

const FieldSet = createBox("gap-4");
function FieldLegend({ className, children }: BoxProps & { variant?: "legend" | "label" }) {
  return <Text className={cn("mb-1.5 text-sm font-medium", className)}>{children}</Text>;
}
const FieldGroup = createBox("w-full gap-5");

function Field({
  className,
  orientation = "vertical",
  children,
  ...props
}: BoxProps & { orientation?: "vertical" | "horizontal" | "responsive" }) {
  const invalid = props["data-invalid"] === true || props["data-invalid"] === "true";
  return (
    <TextClassContext.Provider value={invalid ? "text-destructive" : undefined}>
      <View
        role="group"
        className={cn("w-full gap-2", orientation === "horizontal" ? "flex-row items-center" : "", className)}
        {...(props as ViewProps)}
      >
        {textChildren(children)}
      </View>
    </TextClassContext.Provider>
  );
}

const FieldContent = createBox("flex-1 gap-0.5");
const FieldLabel = createText("text-sm font-medium");
const FieldTitle = createText("text-sm font-medium");
const FieldDescription = createText("text-sm text-muted-foreground");

function FieldSeparator({ className, children }: BoxProps) {
  return (
    <View className={cn("h-5 flex-row items-center gap-2", className)}>
      <View className="h-px flex-1 bg-border" />
      {children ? <Text className="text-muted-foreground">{children}</Text> : null}
      {children ? <View className="h-px flex-1 bg-border" /> : null}
    </View>
  );
}

function FieldError({ className, children, errors }: BoxProps & { errors?: Array<{ message?: string } | undefined> }) {
  const messages = [...new Set((errors ?? []).map((e) => e?.message).filter((m): m is string => Boolean(m)))];
  const content = children ?? (messages.length > 0 ? messages.join("\n") : null);
  if (!content) return null;
  return <View role="alert">{textChildren(content, cn("text-sm text-destructive", className))}</View>;
}

export {
  Field,
  FieldLabel,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLegend,
  FieldSeparator,
  FieldSet,
  FieldContent,
  FieldTitle,
};
