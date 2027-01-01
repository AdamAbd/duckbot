import { Moon } from "lucide-react";
import { NotificationPicture, PICTURE_INK } from "./notification-picture";
import { NOTIFICATION_OPTIONS, type NotificationPickerProps } from "./notification-picker.types";
import { PicturePicker } from "./picture-picker.web";

export function NotificationPicker(props: NotificationPickerProps) {
  return (
    <PicturePicker
      {...props}
      inset
      options={NOTIFICATION_OPTIONS}
      pictureClass="h-26 md:h-31"
      renderPicture={(value) => (
        <NotificationPicture value={value} Part="span" moon={<Moon size={20} color={PICTURE_INK} />} />
      )}
    />
  );
}
