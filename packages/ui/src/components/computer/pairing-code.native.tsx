import { Fragment } from "react";
import { View } from "react-native";
import { cn } from "../../lib/rn";
import { FieldError } from "../ui/field.native";
import { InputOTP, InputOTPGroup, InputOTPSeparator, InputOTPSlot } from "../ui/input-otp.native";
import { Label } from "../ui/label.native";
import { PAIRING_CODE_LENGTH, type PairingCodeProps } from "./pairing-code.types";

/** Nine slots in three groups. Mobile: 30 px slots so all nine fit the 358 column. */
export function PairingCode({ value, onChange, onComplete, invalid, error, disabled, className }: PairingCodeProps) {
  return (
    <View className={cn("w-full flex-col gap-2", className)}>
      <Label>Pairing code</Label>
      <InputOTP
        maxLength={PAIRING_CODE_LENGTH}
        value={value}
        onChange={(v: string) => onChange?.(v.toUpperCase())}
        onComplete={(v: string) => onComplete?.(v.toUpperCase())}
        disabled={disabled}
        autoCapitalize="characters"
        aria-invalid={invalid || undefined}
      >
        {[0, 3, 6].map((start, g) => (
          <Fragment key={start}>
            {g > 0 ? <InputOTPSeparator /> : null}
            <InputOTPGroup>
              {[0, 1, 2].map((o) => (
                <InputOTPSlot key={o} index={start + o} aria-invalid={invalid || undefined} className="w-[30px]" />
              ))}
            </InputOTPGroup>
          </Fragment>
        ))}
      </InputOTP>
      {error ? <FieldError>{error}</FieldError> : null}
    </View>
  );
}
