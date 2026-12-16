import type { AppInfo, Platform } from "@duckbot/data";
import Constants from "expo-constants";
import * as Linking from "expo-linking";
import * as Notifications from "expo-notifications";
import { createPhonePush } from "./phone-push";
import { saveFile } from "./save-file";
import { createSecureTokenStore } from "./token-store";

/** App scheme (app.json `scheme`). Deep links look like `duckbot://bots/chief-of-staff`. */
export const SCHEME = "duckbot";

import { API_URL } from "./config";

let handlerSet = false;
function ensureForegroundHandler() {
  if (handlerSet) return;
  handlerSet = true;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
}

const isDuckBotLink = (url: string) => url.startsWith(`${SCHEME}://`);

/** Mobile (Expo) implementation of the `Platform` seam from @duckbot/data. */
export function createMobilePlatform(): Platform {
  const noop = async () => () => {};
  return {
    kind: "mobile",
    saveFile,
    phonePush: createPhonePush(),
    tokens: createSecureTokenStore(),
    async notify(input) {
      ensureForegroundHandler();
      const current = await Notifications.getPermissionsAsync();
      if (!current.granted) return;
      await Notifications.scheduleNotificationAsync({
        content: { title: input.title, ...(input.body === undefined ? {} : { body: input.body }) },
        trigger: null,
      });
    },
    async openExternal(url) {
      const parsed = new URL(url);
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") throw new Error("Only web links can open");
      // System browser, never an in-app WebView.
      await Linking.openURL(parsed.toString());
    },
    async onDeepLink(handler) {
      const initial = await Linking.getInitialURL();
      if (initial && isDuckBotLink(initial)) handler(initial);
      const sub = Linking.addEventListener("url", ({ url }) => {
        if (isDuckBotLink(url)) handler(url);
      });
      return () => sub.remove();
    },
    async appInfo(): Promise<AppInfo> {
      return { version: Constants.expoConfig?.version ?? "0.0.0", apiBaseUrl: API_URL };
    },
    launchAtLogin: null,
    onPauseAllRuns: noop,
  };
}
