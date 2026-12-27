import { TextInput, type TextInputProps } from "react-native";
import { AUTOFILL, COLOR, NO_AUTOFILL, call, changeEvent, cn } from "../../lib/rn";
import type { TextareaProps } from "./textarea.types";

function Textarea({ className, onChange, onValueChange, onChangeText, disabled, ...props }: TextareaProps) {
  return (
    <TextInput
      importantForAutofill={AUTOFILL}
      multiline
      textAlignVertical="top"
      editable={!disabled}
      placeholderTextColor={COLOR.mutedForeground}
      onChangeText={(value) => {
        call(onChangeText, value);
        call(onValueChange, value);
        call(onChange, changeEvent(value));
      }}
      className={cn(
        "min-h-16 w-full rounded-surface border border-input bg-card px-2.5 py-2 font-sans text-sm text-foreground focus:border-ring",
        (props["aria-invalid"] === true || props["aria-invalid"] === "true") && "border-destructive",
        disabled && "opacity-50",
        className,
      )}
      {...(props as TextInputProps)}
      {...NO_AUTOFILL}
    />
  );
}

export { Textarea };
