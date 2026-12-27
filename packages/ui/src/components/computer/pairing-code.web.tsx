import { cn } from "../../lib/cn";
import { useId } from "react";
import { FieldError } from "../ui/field";
import { InputOTP, InputOTPGroup, InputOTPSeparator, InputOTPSlot } from "../ui/input-otp";
import { Label } from "../ui/label";
import { PAIRING_CODE_LENGTH, type PairingCodeProps } from "./pairing-code.types";

export function PairingCode({ value, onChange, onComplete, invalid, error, disabled, className }: PairingCodeProps) {
  const id = useId();
  return (
    <div data-slot="pairing-code" className={cn("flex w-full flex-col gap-2", className)}>
      <Label htmlFor={id}>Pairing code</Label>
      <InputOTP
        id={id}
        maxLength={PAIRING_CODE_LENGTH}
        value={value}
        onChange={(v) => onChange?.(v.toUpperCase())}
        onComplete={(v: string) => onComplete?.(v.toUpperCase())}
        disabled={disabled}
        aria-invalid={invalid || undefined}
      >
        {[0, 3, 6].map((start, g) => (
          <span key={start} className="contents">
            {g > 0 ? <InputOTPSeparator /> : null}
            <InputOTPGroup>
              {[0, 1, 2].map((o) => (
                <InputOTPSlot key={o} index={start + o} aria-invalid={invalid || undefined} />
              ))}
            </InputOTPGroup>
          </span>
        ))}
      </InputOTP>
      {error ? <FieldError>{error}</FieldError> : null}
    </div>
  );
}
