import { cn } from "../../lib/cn";
import { useId } from "react";
import { FieldError } from "../ui/field";
import { InputOTP, InputOTPGroup, InputOTPSeparator, InputOTPSlot } from "../ui/input-otp";
import { Label } from "../ui/label";
import { PAIRING_CODE_LENGTH, type PairingCodeProps } from "./pairing-code.types";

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
  const id = useId();
  return (
    <div data-slot="pairing-code" className={cn("flex w-full flex-col gap-2", className)}>
      <Label htmlFor={id}>Pairing code</Label>
      <InputOTP
        id={id}
        autoFocus={autoFocus}
        autoComplete="off"
        autoCapitalize="characters"
        aria-describedby={error ? `${id}-error` : undefined}
        pasteTransformer={(text) => text.replace(/[\s-]/g, "")}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.nativeEvent.isComposing || !onSubmit) return;
          event.preventDefault();
          if (!event.repeat) onSubmit();
        }}
        maxLength={PAIRING_CODE_LENGTH}
        value={value}
        onChange={(v) => onChange?.(v.toUpperCase())}
        onComplete={(v: string) => onComplete?.(v.toUpperCase())}
        disabled={disabled}
        aria-invalid={invalid || undefined}
      >
        {[0, 4].map((start, g) => (
          <span key={start} className="contents">
            {g > 0 ? <InputOTPSeparator /> : null}
            <InputOTPGroup>
              {[0, 1, 2, 3].map((o) => (
                <InputOTPSlot key={o} className="h-10" index={start + o} aria-invalid={invalid || undefined} />
              ))}
            </InputOTPGroup>
          </span>
        ))}
      </InputOTP>
      {error ? <FieldError id={`${id}-error`}>{error}</FieldError> : null}
    </div>
  );
}
