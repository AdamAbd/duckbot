import { Check } from "lucide-react";
import { RadioGroup, RadioGroupItem } from "../ui/radio-group";
import { THEME_OPTIONS, type ThemePickerProps, type ThemeValue } from "./theme-picker.types";
import { ThemePreview } from "./theme-preview";

export function ThemePicker({ label, value, onValueChange }: ThemePickerProps) {
  return (
    <RadioGroup
      aria-label={label}
      value={value}
      onValueChange={(next) => onValueChange(next as ThemeValue)}
      className="grid-cols-3 gap-3 md:gap-4"
    >
      {THEME_OPTIONS.map((o) => (
        <label
          key={o.value}
          className="group/theme relative flex min-w-0 cursor-pointer flex-col gap-3 p-1 text-sm text-muted-foreground has-data-checked:text-foreground"
        >
          {/* The picture shows the choice and the focus. */}
          <RadioGroupItem value={o.value} aria-label={o.label} className="pointer-events-none absolute opacity-0" />
          <span
            aria-hidden
            className="relative block h-21 overflow-hidden rounded-surface border border-border outline-offset-2 outline-primary group-has-data-checked/theme:outline-2 group-has-[:focus-visible]/theme:ring-3 group-has-[:focus-visible]/theme:ring-ring/50 md:h-29"
          >
            <ThemePreview value={o.value} Part="span" />
          </span>
          <span aria-hidden className="flex items-center justify-center gap-1.5">
            {o.label}
            <Check className="hidden size-3.5 group-has-data-checked/theme:block" />
          </span>
        </label>
      ))}
    </RadioGroup>
  );
}
