import * as RadioGroupPrimitive from "@rn-primitives/radio-group";
import { Check } from "lucide-react-native";
import { View } from "react-native";
import { Icon, Text, cn } from "../../lib/rn";
import type { PicturePickerProps } from "./picture-picker.types";

export function PicturePicker<V extends string>({
  label,
  options,
  value,
  onValueChange,
  insetSelection,
  pictureClass,
  renderPicture,
}: PicturePickerProps<V> & { insetSelection?: boolean }) {
  return (
    <RadioGroupPrimitive.Root
      aria-label={label}
      value={value}
      onValueChange={(next) => onValueChange(next as V)}
      className={cn("w-full flex-row", insetSelection ? "gap-2" : "gap-3")}
    >
      {options.map((o) => {
        const on = o.value === value;
        return (
          <RadioGroupPrimitive.Item
            key={o.value}
            value={o.value}
            accessibilityLabel={o.label}
            className={cn("min-w-0 flex-1 active:opacity-80", insetSelection ? "gap-2.5" : "gap-2")}
          >
            {insetSelection ? (
              <View className={cn("overflow-hidden rounded-[16px]", pictureClass)}>
                {renderPicture(o.value)}
                {on ? (
                  <View
                    pointerEvents="none"
                    className="absolute inset-0 rounded-[16px] border-2 border-primary dark:border-background"
                  />
                ) : null}
              </View>
            ) : (
              <View className={cn("rounded-[16px] border-2 p-0.5", on ? "border-primary" : "border-transparent")}>
                <View className={cn("overflow-hidden rounded-surface border border-border", pictureClass)}>
                  {renderPicture(o.value)}
                </View>
              </View>
            )}
            <View className="flex-row flex-wrap items-center justify-center gap-x-1.5">
              <Text
                className={cn(
                  "shrink text-center",
                  on ? "font-medium" : insetSelection ? "text-foreground" : "text-muted-foreground",
                )}
              >
                {o.label}
              </Text>
              {on ? <Icon as={Check} size={14} /> : null}
            </View>
          </RadioGroupPrimitive.Item>
        );
      })}
    </RadioGroupPrimitive.Root>
  );
}
