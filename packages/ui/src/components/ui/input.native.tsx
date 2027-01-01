import type { TextInputProps } from "react-native";
import { AUTOFILL, usePlaceholderColor, NO_AUTOFILL, call, isInvalid, changeEvent, cn } from "../../lib/rn";
import { FieldInput, FieldTarget, fieldFace } from "./field-target.native";
import type { InputProps } from "./input.types";

const KEYBOARD: Record<string, TextInputProps["keyboardType"]> = {
  email: "email-address",
  number: "numeric",
  tel: "phone-pad",
  url: "url",
};

/** 40 px input. Web-style `onChange(event)` and `type="password"` work too. */
function Input({ className, type, onBlur, onChange, onValueChange, onChangeText, disabled, ...props }: InputProps) {
  const invalid = isInvalid(props);
  return (
    <FieldTarget className={className} disabled={Boolean(disabled)}>
      <FieldInput
        importantForAutofill={AUTOFILL}
        editable={!disabled}
        secureTextEntry={type === "password"}
        keyboardType={typeof type === "string" ? KEYBOARD[type] : undefined}
        autoCapitalize={type === "email" || type === "password" || type === "url" ? "none" : undefined}
        placeholderTextColor={usePlaceholderColor()}
        textAlignVertical="center"
        hitSlop={4}
        onEndEditing={(event) => call(onBlur, changeEvent(event.nativeEvent.text))}
        onChangeText={(value) => {
          call(onChangeText, value);
          call(onValueChange, value);
          call(onChange, changeEvent(value));
        }}
        className={cn(
          // Android TextInput: its own vertical padding or a fixed `lineHeight` (`text-sm`) pushes the text up and
          // clips the glyph tops at h-10, so no padding and a size-only font class.
          "h-10 w-full min-w-0 rounded-surface border border-input bg-card px-2.5 py-0 font-sans text-[14px] text-foreground focus:border-ring",
          invalid && "border-destructive",
          disabled && "opacity-50",
          fieldFace(className),
        )}
        {...(props as TextInputProps)}
        {...NO_AUTOFILL}
      />
    </FieldTarget>
  );
}

export { Input };
