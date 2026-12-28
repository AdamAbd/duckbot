import * as RadioGroupPrimitive from "@rn-primitives/radio-group";
import { Check } from "lucide-react-native";
import { View } from "react-native";
import { Icon, Text, cn } from "../../lib/rn";
import { THEME_OPTIONS, type ThemePickerProps, type ThemeValue } from "./theme-picker.types";
import { ThemePreview } from "./theme-preview";

export function ThemePicker({ label, value, onValueChange }: ThemePickerProps) {
  return (
    <RadioGroupPrimitive.Root
      aria-label={label}
      value={value}
      onValueChange={(next) => onValueChange(next as ThemeValue)}
      className="w-full flex-row gap-3"
    >
      {THEME_OPTIONS.map((o) => {
        const on = o.value === value;
        return (
          <RadioGroupPrimitive.Item
            key={o.value}
            value={o.value}
            accessibilityLabel={o.label}
            className="min-w-0 flex-1 gap-2 active:opacity-80"
          >
            <View className={cn("rounded-[16px] border-2 p-0.5", on ? "border-primary" : "border-transparent")}>
              <View className="h-21 overflow-hidden rounded-surface border border-border">
                <ThemePreview value={o.value} Part={View} />
              </View>
            </View>
            <View className="flex-row items-center justify-center gap-1.5">
              <Text className={on ? undefined : "text-muted-foreground"}>{o.label}</Text>
              {on ? <Icon as={Check} size={14} /> : null}
            </View>
          </RadioGroupPrimitive.Item>
        );
      })}
    </RadioGroupPrimitive.Root>
  );
}
