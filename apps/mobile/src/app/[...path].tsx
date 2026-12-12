import { RegistryOutlet } from "@duckbot/features";
import { useLocalSearchParams } from "expo-router";
import { ExpoNavigation } from "../nav/expo-navigation";

/** Every canonical route (routes.md) renders the matching `@duckbot/features` screen. */
export default function FeatureRoute() {
  const { path } = useLocalSearchParams<{ path: string[] }>();
  const segments = (Array.isArray(path) ? path : [path]).filter(Boolean).map(String);
  const pathname = `/${segments.map(encodeURIComponent).join("/")}`;
  return (
    <ExpoNavigation pathname={pathname}>
      <RegistryOutlet />
    </ExpoNavigation>
  );
}
