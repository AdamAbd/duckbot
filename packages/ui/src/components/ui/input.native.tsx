import { TextInput, type TextInputProps } from "react-native";
import { AUTOFILL, COLOR, NO_AUTOFILL, call, changeEvent, cn } from "../../lib/rn";
import type { InputProps } from "./input.types";

const KEYBOARD: Record<string, TextInputProps["keyboardType"]> = {
  email: "email-address",
  number: "numeric",
  tel: "phone-pad",
  url: "url",
};

/** Pill input (`control` radius). Web-style `onChange(event)` and `type="password"` work too. */
function Input({ className, type, onBlur, onChange, onValueChange, onChangeText, disabled, ...props }: InputProps) {
  const invalid = props["aria-invalid"] === true || props["aria-invalid"] === "true";
  return (
    <TextInput
      importantForAutofill={AUTOFILL}
      editable={!disabled}
      secureTextEntry={type === "password"}
      keyboardType={typeof type === "string" ? KEYBOARD[type] : undefined}
      autoCapitalize={type === "email" || type === "password" || type === "url" ? "none" : undefined}
      placeholderTextColor={COLOR.mutedForeground}
      textAlignVertical="center"
      onEndEditing={(event) => call(onBlur, changeEvent(event.nativeEvent.text))}
      onChangeText={(value) => {
        call(onChangeText, value);
        call(onValueChange, value);
        call(onChange, changeEvent(value));
      }}
      className={cn(
        // Android TextInput: its own vertical padding or a fixed `lineHeight` (`text-sm`) pushes the text up and
        // clips the glyph tops at h-9, so no padding and a size-only font class.
        "h-9 w-full min-w-0 rounded-control border border-input bg-transparent px-3 py-0 font-sans text-[14px] text-foreground",
        invalid && "border-destructive",
        disabled && "opacity-50",
        className,
      )}
      {...(props as TextInputProps)}
      {...NO_AUTOFILL}
    />
  );
}

export { Input };
