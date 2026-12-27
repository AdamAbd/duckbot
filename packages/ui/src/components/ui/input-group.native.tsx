import { TextInput, View, type TextInputProps } from "react-native";
import {
  AUTOFILL,
  COLOR,
  NO_AUTOFILL,
  TextClassContext,
  call,
  changeEvent,
  cn,
  createText,
  textChildren,
  type BoxProps,
} from "../../lib/rn";
import { Button } from "./button.native";

/** 40 px input with addons (icons, buttons, text) inside the border. */
function InputGroup({ className, children }: BoxProps) {
  return (
    <View
      role="group"
      className={cn("h-10 w-full min-w-0 flex-row items-center rounded-surface border border-input bg-card", className)}
    >
      {children}
    </View>
  );
}

function InputGroupAddon({
  className,
  children,
  align = "inline-start",
}: BoxProps & { align?: "inline-start" | "inline-end" | "block-start" | "block-end" }) {
  return (
    <TextClassContext.Provider value="text-sm text-muted-foreground">
      <View
        className={cn(
          "flex-row items-center justify-center gap-2 py-1.5",
          align === "inline-start" && "pl-2.5",
          align === "inline-end" && "pr-2.5",
          align.startsWith("block") && "w-full px-2.5",
          className,
        )}
      >
        {textChildren(children)}
      </View>
    </TextClassContext.Provider>
  );
}

function InputGroupButton({
  className,
  children,
  size = "xs",
  variant = "ghost",
  ...props
}: BoxProps & {
  size?: "xs" | "sm" | "icon-xs" | "icon-sm";
  variant?: "default" | "outline" | "secondary" | "ghost";
}) {
  return (
    <Button size={size} variant={variant} className={className} {...props}>
      {children}
    </Button>
  );
}

const InputGroupText = createText("text-sm text-muted-foreground");

function InputGroupInput({
  className,
  onChange,
  onValueChange,
  onChangeText,
  type,
  disabled,
  autoCorrect,
  ...props
}: BoxProps & {
  onChange?: unknown;
  onValueChange?: unknown;
  onChangeText?: unknown;
  type?: string;
}) {
  return (
    <TextInput
      importantForAutofill={AUTOFILL}
      editable={!disabled}
      autoCorrect={
        type === "password" || autoCorrect === "off"
          ? false
          : typeof autoCorrect === "boolean"
            ? autoCorrect
            : undefined
      }
      autoCapitalize={type === "password" ? "none" : undefined}
      secureTextEntry={type === "password"}
      hitSlop={5}
      placeholderTextColor={COLOR.mutedForeground}
      onChangeText={(v) => {
        call(onChangeText, v);
        call(onValueChange, v);
        call(onChange, changeEvent(v));
      }}
      className={cn("h-full flex-1 px-2.5 py-0 font-sans text-[14px] text-foreground", className)}
      {...(props as TextInputProps)}
      {...NO_AUTOFILL}
    />
  );
}

function InputGroupTextarea({
  className,
  onChange,
  onValueChange,
  onChangeText,
  ...props
}: BoxProps & {
  onChange?: unknown;
  onValueChange?: unknown;
  onChangeText?: unknown;
}) {
  return (
    <TextInput
      importantForAutofill={AUTOFILL}
      multiline
      textAlignVertical="top"
      placeholderTextColor={COLOR.mutedForeground}
      onChangeText={(v) => {
        call(onChangeText, v);
        call(onValueChange, v);
        call(onChange, changeEvent(v));
      }}
      className={cn("min-h-16 flex-1 px-3 py-2.5 font-sans text-sm text-foreground", className)}
      {...(props as TextInputProps)}
      {...NO_AUTOFILL}
    />
  );
}

export { InputGroup, InputGroupAddon, InputGroupButton, InputGroupText, InputGroupInput, InputGroupTextarea };
