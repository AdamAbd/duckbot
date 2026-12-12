import "../global.css";
import { PortalHost } from "@rn-primitives/portal";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { LogBox } from "react-native";
import { tokens } from "@duckbot/tokens";
import { AppProviders } from "../providers";

// Expo DOM sends a prop update to a WebView that already unmounted (dev-only noise).
LogBox.ignoreLogs(["DomWebView.injectJavaScript", "[genui]"]);

export default function RootLayout() {
  return (
    <AppProviders>
      <StatusBar style="dark" />
      <Stack
        screenOptions={{
          headerShown: false,
          animation: "fade",
          contentStyle: { backgroundColor: tokens.color.light.background },
        }}
      />
      <PortalHost />
    </AppProviders>
  );
}
