import "../global.css";
import { PortalHost } from "@rn-primitives/portal";
import { useUniwind } from "uniwind";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import { LogBox, Platform } from "react-native";
import * as NavigationBar from "expo-navigation-bar";
import { tokens } from "@duckbot/tokens";
import { AppProviders } from "../providers";

// Expo DOM sends a prop update to a WebView that already unmounted (dev-only noise).
LogBox.ignoreLogs(["DomWebView.injectJavaScript", "[genui]"]);

export default function RootLayout() {
  const { theme } = useUniwind();
  const dark = theme === "dark";
  // The canvas extends behind the three Android buttons. Match the icons to the app theme.
  useEffect(() => {
    if (Platform.OS === "android") NavigationBar.setStyle(dark ? "light" : "dark");
  }, [dark]);
  return (
    <AppProviders>
      <StatusBar style={dark ? "light" : "dark"} />
      <Stack
        screenOptions={{
          headerShown: false,
          animation: "fade",
          contentStyle: { backgroundColor: dark ? tokens.color.dark.background : tokens.color.light.background },
        }}
      />
      <PortalHost />
    </AppProviders>
  );
}
