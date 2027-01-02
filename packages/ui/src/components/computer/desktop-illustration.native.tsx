import { Image, Share } from "react-native";

export function DesktopIllustration() {
  return (
    <Image
      source={require("./desktop-illustration.png")}
      accessible={false}
      className="h-[140px] w-full"
      resizeMode="cover"
    />
  );
}

export async function shareAppLink(message: string) {
  await Share.share({ message });
}
