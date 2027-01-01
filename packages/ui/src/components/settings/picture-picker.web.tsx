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
  inset = false,
  renderPicture,
}: PicturePickerProps<V> & { inset?: boolean }) {
  return (
    <RadioGroup
      aria-label={label}
      value={value}
      onValueChange={(next) => onValueChange(next as V)}
      className={inset ? "w-full max-w-[600px] grid-cols-3 gap-2 md:gap-3" : "grid-cols-3 gap-3 md:gap-4"}
    >
      {options.map((o) => (
        <label
          key={o.value}
          className={cn(
            "group/picture relative flex min-w-0 cursor-pointer flex-col gap-3 text-sm",
            inset ? "text-foreground" : "p-1 text-muted-foreground has-data-checked:text-foreground",
          )}
        >
          {/* The picture shows the choice and the focus. */}
          <RadioGroupItem value={o.value} aria-label={o.label} className="pointer-events-none absolute opacity-0" />
          <span
            aria-hidden
            className={cn(
              "relative block overflow-hidden group-has-[:focus-visible]/picture:ring-3 group-has-[:focus-visible]/picture:ring-ring/50",
              inset
                ? "rounded-2xl after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] group-has-data-checked/picture:after:border-2 group-has-data-checked/picture:after:border-foreground"
                : "rounded-surface border border-border outline-primary outline-offset-2 group-has-data-checked/picture:outline-2",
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
