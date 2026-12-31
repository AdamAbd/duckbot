import { Icon } from "@duckbot/ui";
import { Cloud } from "lucide-react";

/** The compact Computers list is on the web and Desktop. */
export function DesktopIllustration() {
  return null;
}

/** The mark is an image of the web bundle. The mobile application shows a cloud. */
export function InstaboxMark({ large }: { large: boolean }) {
  return <Icon as={Cloud} className={large ? "size-7" : "size-5"} />;
}
