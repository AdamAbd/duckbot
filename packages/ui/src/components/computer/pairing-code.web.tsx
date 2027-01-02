import { cn } from "../../lib/cn";
import { useId } from "react";
import { FieldError } from "../ui/field";
import { InputOTP, InputOTPSlot } from "../ui/input-otp";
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
      <Label className="leading-5" htmlFor={id}>
        Pairing code
      </Label>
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
        containerClassName="min-h-11 w-full justify-between gap-1 has-disabled:opacity-100"
        maxLength={PAIRING_CODE_LENGTH}
        value={value}
        onChange={(v) => onChange?.(v.toUpperCase())}
        onComplete={(v: string) => onComplete?.(v.toUpperCase())}
        disabled={disabled}
        aria-invalid={invalid || undefined}
      >
        {Array.from({ length: PAIRING_CODE_LENGTH }, (_, index) => (
          <InputOTPSlot
            key={index}
            index={index}
            aria-invalid={invalid || undefined}
            className="h-10 w-9 shrink rounded-surface border-l first:rounded-l-surface last:rounded-r-surface"
          />
        ))}
      </InputOTP>
      {error ? <FieldError id={`${id}-error`}>{error}</FieldError> : null}
    </div>
  );
}
