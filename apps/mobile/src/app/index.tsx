import { RegistryOutlet } from "@duckbot/features";
import { ExpoNavigation } from "../nav/expo-navigation";

/** `/`: guests see Welcome (K2), signed-in Users go to their Chief of Staff chat. */
export default function Home() {
  return (
    <ExpoNavigation pathname="/">
      <RegistryOutlet />
    </ExpoNavigation>
  );
}
