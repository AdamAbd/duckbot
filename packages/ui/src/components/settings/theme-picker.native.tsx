import { View } from "react-native";
import { PicturePicker } from "./picture-picker.native";
import { THEME_OPTIONS, type ThemePickerProps } from "./theme-picker.types";
import { ThemePreview } from "./theme-preview";

export function ThemePicker(props: ThemePickerProps) {
  return (
    <PicturePicker
      {...props}
      options={THEME_OPTIONS}
      pictureClass="h-21"
      renderPicture={(value) => <ThemePreview value={value} Part={View} />}
    />
  );
}
