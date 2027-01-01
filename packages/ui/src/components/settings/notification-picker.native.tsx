import { Moon } from "lucide-react-native";
import { View } from "react-native";
import { NotificationPicture, PICTURE_INK } from "./notification-picture";
import { NOTIFICATION_OPTIONS, type NotificationPickerProps } from "./notification-picker.types";
import { PicturePicker } from "./picture-picker.native";

export function NotificationPicker(props: NotificationPickerProps) {
  return (
    <PicturePicker
      {...props}
      options={NOTIFICATION_OPTIONS}
      insetSelection
      pictureClass="h-26"
      renderPicture={(value) => (
        <NotificationPicture value={value} Part={View} moon={<Moon size={20} color={PICTURE_INK} />} />
      )}
    />
  );
}
