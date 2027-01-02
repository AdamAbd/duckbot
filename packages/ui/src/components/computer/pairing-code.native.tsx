import { View } from "react-native";
import { cn } from "../../lib/rn";
import { FieldError } from "../ui/field.native";
import { InputOTP, InputOTPSlot } from "../ui/input-otp.native";
import { Label } from "../ui/label.native";
import { PAIRING_CODE_LENGTH, type PairingCodeProps } from "./pairing-code.types";

/** Each character uses one slot. */
export function PairingCode({
  value,
  onChange,
  onComplete,
  invalid,
  error,
  disabled,
  autoFocus,
  onSubmit,
  className,
}: PairingCodeProps) {
  return (
    <View className={cn("w-full flex-col gap-2", className)}>
      <Label className="leading-5">Pairing code</Label>
      <InputOTP
        aria-label="Pairing code"
        containerClassName="w-full justify-between gap-1 opacity-100"
        maxLength={PAIRING_CODE_LENGTH}
        autoFocus={autoFocus}
        onSubmitEditing={onSubmit}
        stripSeparators
        value={value}
        onChange={(v: string) => onChange?.(v.toUpperCase())}
        onComplete={(v: string) => onComplete?.(v.toUpperCase())}
        disabled={disabled}
        autoCapitalize="characters"
        aria-invalid={invalid || undefined}
      >
        {Array.from({ length: PAIRING_CODE_LENGTH }, (_, index) => (
          <InputOTPSlot
            key={index}
            index={index}
            aria-invalid={invalid || undefined}
            className={cn("h-10 w-9 shrink rounded-surface border-l", invalid && "border-destructive")}
          />
        ))}
      </InputOTP>
      {error ? <FieldError>{error}</FieldError> : null}
    </View>
  );
}
