import { PickPermissionError, type AppInfo, type PickedChatFile, type Platform } from "@duckbot/data";
import { getDocumentAsync } from "expo-document-picker";
import Constants from "expo-constants";
import { getInfoAsync, readAsStringAsync } from "expo-file-system/legacy";
import {
  launchCameraAsync,
  launchImageLibraryAsync,
  requestCameraPermissionsAsync,
  type ImagePickerOptions,
} from "expo-image-picker";
import * as Linking from "expo-linking";
import * as Notifications from "expo-notifications";
import { NativeModules, Platform as ReactNative } from "react-native";
import { createPhonePush } from "./phone-push";
import { saveFile } from "./save-file";
import type { ServerSession } from "./server-session";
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

interface PickedAsset {
  uri: string;
  name: string;
  size?: number | null;
  mimeType?: string | null;
}

async function toChatFile(asset: PickedAsset): Promise<PickedChatFile> {
  // Read only local picker results. Expo Go can scope its File API to a different cache directory.
  if (!/^(file|content):\/\//.test(asset.uri)) throw new Error("Select a local file.");
  let size = asset.size;
  if (size == null) {
    try {
      const info = await getInfoAsync(asset.uri);
      if (info.exists && "size" in info && typeof info.size === "number") size = info.size;
    } catch {
      // Fall back to reading the blob size below.
    }
  }
  let cachedBlob: Blob | null = null;
  const loadBlob = async () => {
    if (!cachedBlob) cachedBlob = await (await fetch(asset.uri)).blob();
    return cachedBlob;
  };
  if (size == null) {
    try {
      size = (await loadBlob()).size;
    } catch {
      size = 0;
    }
  }
  const readBase64 = async () => {
    // Android exports photos to the app cache. Leave content providers on the Blob path.
    if (ReactNative.OS === "android" && asset.uri.startsWith("file://") && !cachedBlob) {
      return readAsStringAsync(asset.uri, { encoding: "base64" });
    }
    const blob = await loadBlob();
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("Cannot read this file."));
      reader.onload = () => {
        const value = reader.result;
        if (typeof value !== "string" || !value.includes(",")) reject(new Error("Cannot read this file."));
        else resolve(value.slice(value.indexOf(",") + 1));
      };
      reader.readAsDataURL(blob);
    });
  };
  return {
    name: asset.name,
    size,
    type: asset.mimeType ?? "",
    previewUri: asset.uri,
    readBase64,
  };
}

async function pickDocuments(): Promise<PickedAsset[]> {
  const picked = await getDocumentAsync({
    multiple: true,
    copyToCacheDirectory: true,
    // Android SAF greys out `.md` and `.csv` with narrow MIME filters; `use-chat-files.ts`
    // validates the extension, MIME type, and 5 MB size cap after selection.
    type: [
      "text/*",
      "text/markdown",
      "text/csv",
      "text/comma-separated-values",
      "image/png",
      "image/jpeg",
      "image/webp",
      "application/pdf",
      "application/json",
      "application/octet-stream",
    ],
  });
  return picked.canceled ? [] : picked.assets;
}

const PICTURES = { mediaTypes: ["images"], quality: 0.8 } satisfies ImagePickerOptions;

/** The photo picker of the phone needs no permission. The camera does. */
async function pickPictures(from: "photos" | "camera"): Promise<PickedAsset[]> {
  if (from === "camera" && !(await requestCameraPermissionsAsync()).granted) throw new PickPermissionError(from);
  const picked =
    from === "camera"
      ? await launchCameraAsync(PICTURES)
      : await launchImageLibraryAsync({
          ...PICTURES,
          allowsMultipleSelection: true,
        });
  if (picked.canceled) return [];
  // Android can report the original size. Measure the exported file after compression.
  return picked.assets.map(({ uri, fileName, mimeType }, i) => ({
    uri,
    name: fileName ?? `photo-${i + 1}.${uri.split(".").pop() ?? "jpg"}`,
    mimeType,
  }));
}

/** Mobile (Expo) implementation of the `Platform` seam from @duckbot/data. */
export function createMobilePlatform(server?: Pick<ServerSession, "origin" | "scope" | "tokens">): Platform {
  const origin = server?.origin ?? API_URL;
  const noop = async () => () => {};
  return {
    kind: "mobile",
    ...(ReactNative.OS === "android"
      ? {
          ...(NativeModules?.WebRTCModule
            ? {
                prepareLiveCall: async (interrupt: () => void) =>
                  (await import("./call-audio")).prepareLiveCall(interrupt),
              }
            : {}),
          saveData: async () => (await import("./android-input")).androidInput?.saveData?.() ?? false,
          showKeyboard: () => {
            void import("./android-input").then(({ androidInput }) => androidInput?.showKeyboard()).catch(() => {});
          },
          openSpeech: async (audio, notify) => (await import("./speech")).openSpeech(audio, notify),
          microphone: async (...args: Parameters<NonNullable<Platform["microphone"]>>) =>
            (await import("./microphone")).recordAndroid(...args),
          openMicrophoneSettings: async () => (await import("react-native")).Linking.openSettings(),
        }
      : {}),
    saveFile,
    async pickSkillArchive() {
      const result = await getDocumentAsync({
        multiple: false,
        copyToCacheDirectory: true,
        type: ["application/zip", "application/x-zip-compressed", "application/octet-stream"],
      });
      return result.assets?.[0] ? toChatFile(result.assets[0]) : null;
    },
    pickChatFiles: async (from) =>
      Promise.all((from === "files" ? await pickDocuments() : await pickPictures(from)).map(toChatFile)),
    ...(origin === API_URL ? { phonePush: createPhonePush(server?.scope) } : {}),
    openNotificationSettings: () => Linking.openSettings(),
    tokens: server?.tokens ?? createSecureTokenStore(),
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
    thisDevice: async () => ({ app: ReactNative.OS === "ios" ? "ios" : "android", name: Constants.deviceName ?? "" }),
    async appInfo(): Promise<AppInfo> {
      return { version: Constants.expoConfig?.version ?? "0.0.0", apiBaseUrl: origin };
    },
    launchAtLogin: null,
    onPauseAllRuns: noop,
  };
}
