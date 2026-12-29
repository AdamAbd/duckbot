import { PicturePicker } from "./picture-picker.web";
import { THEME_OPTIONS, type ThemePickerProps } from "./theme-picker.types";
import { ThemePreview } from "./theme-preview";

export function ThemePicker(props: ThemePickerProps) {
  return (
    <PicturePicker
      {...props}
      options={THEME_OPTIONS}
      pictureClass="h-21 md:h-29"
      renderPicture={(value) => <ThemePreview value={value} Part="span" />}
    />
  );
}
