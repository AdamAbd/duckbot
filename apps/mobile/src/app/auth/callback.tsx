import { router } from "expo-router";
import { useEffect } from "react";
import { View } from "react-native";
import { Spinner } from "@duckbot/ui";

/**
 * `duckbot://auth/callback?code&state`: the OAuth auth session (`signInWithProvider`) reads the
 * code from its own result. Expo Router also receives the link; this screen only steps back to
 * the screen that started sign-in (or home on a cold start). It never exchanges the code.
 */
export default function AuthCallback() {
  useEffect(() => {
    const id = setTimeout(() => {
      if (router.canGoBack()) router.back();
      else router.replace("/");
    }, 0);
    return () => clearTimeout(id);
  }, []);
  return (
    <View className="flex-1 items-center justify-center bg-background">
      <Spinner />
    </View>
  );
}
