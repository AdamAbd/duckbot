import { View } from "react-native";
import { Avatar, AvatarFallback, AvatarImage } from "./avatar.native";
import { Button } from "./button.native";
import type { PictureFieldProps } from "./picture-field.types";

export function PictureField({ picture, initials, disabled = false, onChoose, onRemove }: PictureFieldProps) {
  return (
    <View className="flex-row items-center gap-4">
      <Avatar alt="Your picture" className="size-15">
        <AvatarImage src={picture} />
        <AvatarFallback>{initials}</AvatarFallback>
      </Avatar>
      <View className="flex-row flex-wrap items-center gap-2">
        <Button variant="outline" size="sm" disabled={disabled} onPress={onChoose}>
          Upload picture
        </Button>
        {onRemove ? (
          <Button variant="ghost" size="sm" disabled={disabled} onPress={onRemove}>
            Remove
          </Button>
        ) : null}
      </View>
    </View>
  );
}
