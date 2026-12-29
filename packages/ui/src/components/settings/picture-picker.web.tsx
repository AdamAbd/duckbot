import { Check } from "lucide-react";
import { cn } from "../../lib/cn";
import { RadioGroup, RadioGroupItem } from "../ui/radio-group";
import type { PicturePickerProps } from "./picture-picker.types";

export function PicturePicker<V extends string>({
  label,
  options,
  value,
  onValueChange,
  pictureClass,
  renderPicture,
}: PicturePickerProps<V>) {
  return (
    <RadioGroup
      aria-label={label}
      value={value}
      onValueChange={(next) => onValueChange(next as V)}
      className="grid-cols-3 gap-3 md:gap-4"
    >
      {options.map((o) => (
        <label
          key={o.value}
          className="group/picture relative flex min-w-0 cursor-pointer flex-col gap-3 p-1 text-sm text-muted-foreground has-data-checked:text-foreground"
        >
          {/* The picture shows the choice and the focus. */}
          <RadioGroupItem value={o.value} aria-label={o.label} className="pointer-events-none absolute opacity-0" />
          <span
            aria-hidden
            className={cn(
              "relative block overflow-hidden rounded-surface border border-border outline-offset-2 outline-primary group-has-data-checked/picture:outline-2 group-has-[:focus-visible]/picture:ring-3 group-has-[:focus-visible]/picture:ring-ring/50",
              pictureClass,
            )}
          >
            {renderPicture(o.value)}
          </span>
          <span aria-hidden className="flex items-center justify-center gap-1.5">
            {o.label}
            <Check className="hidden size-3.5 group-has-data-checked/picture:block" />
          </span>
        </label>
      ))}
    </RadioGroup>
  );
}
