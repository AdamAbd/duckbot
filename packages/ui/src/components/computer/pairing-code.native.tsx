import { Fragment } from "react";
import { View } from "react-native";
import { cn } from "../../lib/rn";
import { FieldError } from "../ui/field.native";
import { InputOTP, InputOTPGroup, InputOTPSeparator, InputOTPSlot } from "../ui/input-otp.native";
import { Label } from "../ui/label.native";
import { PAIRING_CODE_LENGTH, type PairingCodeProps } from "./pairing-code.types";

/** Eight slots in two groups. */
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
      <Label>Pairing code</Label>
      <InputOTP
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
        {[0, 4].map((start, g) => (
          <Fragment key={start}>
            {g > 0 ? <InputOTPSeparator /> : null}
            <InputOTPGroup>
              {[0, 1, 2, 3].map((o) => (
                <InputOTPSlot key={o} index={start + o} aria-invalid={invalid || undefined} className="h-10 w-[30px]" />
              ))}
            </InputOTPGroup>
          </Fragment>
        ))}
      </InputOTP>
      {error ? <FieldError>{error}</FieldError> : null}
    </View>
  );
}
