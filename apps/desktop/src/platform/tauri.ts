import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { createDocumentTheme } from "@duckbot/data";
import { COMMANDS, EVENTS } from "./commands";
import type {
  AppInfo,
  BridgeAllowedFolder,
  BridgePauseAllResult,
  BridgeSession,
  BridgeSessionUpdate,
  BridgeStatus,
  DesktopBridge,
  LaunchAtLoginStatus,
  NotificationAction,
  Platform,
} from "@duckbot/data";

/** The Bridge seam: allowlisted Tauri commands and two events. */
export function createTauriBridge(): DesktopBridge {
  return {
    status: () => invoke<BridgeStatus>(COMMANDS.bridgeStatus),
    pairStart: (method) => invoke<BridgeStatus>(COMMANDS.bridgePairStart, { method: method ?? null }),
    pairCancel: () => invoke<BridgeStatus>(COMMANDS.bridgePairCancel),
    unpair: () => invoke<BridgeStatus>(COMMANDS.bridgeUnpair),
    listFolders: () => invoke<BridgeAllowedFolder[]>(COMMANDS.bridgeFoldersList),
    addFolder: () => invoke<BridgeAllowedFolder | null>(COMMANDS.bridgeFoldersAdd),
    removeFolder: (id) => invoke<boolean>(COMMANDS.bridgeFoldersRemove, { id }),
    listSessions: () => invoke<BridgeSession[]>(COMMANDS.bridgeSessionsList),
    stopAll: () => invoke<BridgePauseAllResult>(COMMANDS.bridgeSessionsStopAll),
    onStatus: (handler) => listen<BridgeStatus>(EVENTS.bridgeStatus, (event) => handler(event.payload)),
    onSession: (handler) => listen<BridgeSessionUpdate>(EVENTS.bridgeSession, (event) => handler(event.payload)),
  };
}

/** True inside the Tauri WebView (the IPC bridge exists). */
export function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

/** The same systems as `SETTINGS_URL` in `src-tauri/src/microphone.rs`. */
const hasMicrophoneSettings = () => /Macintosh|Windows/.test(navigator.userAgent);

/** Desktop platform: every native call is one allowlisted Tauri command. */
export function createTauriPlatform(): Platform {
  const paintDocument = createDocumentTheme();
  return {
    kind: "desktop",
    tokens: {
      getToken: () => invoke<string | null>(COMMANDS.authGetToken),
      setToken: (token) => invoke<void>(COMMANDS.authSetToken, { token }),
      clearToken: () => invoke<void>(COMMANDS.authClearToken),
    },
    notify: async ({ title, body, approval }) => {
      // M8: "Needs you" Approvals get native Approve / Deny buttons (macOS).
      if (approval) {
        await invoke<boolean>(COMMANDS.notifyApproval, {
          deskItemId: approval.deskItemId,
          bot: approval.bot,
          title,
          body: body ?? null,
        });
        return;
      }
      await invoke<void>(COMMANDS.notify, { title, body: body ?? null });
    },
    onNotificationAction: (handler) =>
      listen<NotificationAction>(EVENTS.notificationAction, (event) => handler(event.payload)),
    // M8 Theme: the WebView (`.dark`) and the native window (title bar).
    applyTheme: (choice) => {
      paintDocument(choice);
      void invoke<void>(COMMANDS.appSetTheme, { theme: choice }).catch(() => undefined);
    },
    openExternal: (url) => invoke<void>(COMMANDS.openExternal, { url }),
    async onDeepLink(handler) {
      const unlisten = await listen<string[]>(EVENTS.deepLink, (event) => event.payload.forEach(handler));
      // Cold start: links that arrived before the SPA listened.
      const pending = await invoke<string[]>(COMMANDS.deepLinkTakePending);
      pending.forEach(handler);
      return unlisten;
    },
    appInfo: () => invoke<AppInfo>(COMMANDS.appInfo),
    launchAtLogin: {
      status: () => invoke<LaunchAtLoginStatus>(COMMANDS.autostartStatus),
      setEnabled: (enabled) => invoke<void>(COMMANDS.autostartSetEnabled, { enabled }),
      openSettings: () => invoke<void>(COMMANDS.autostartOpenSettings),
    },
    ...(hasMicrophoneSettings() ? { openMicrophoneSettings: () => invoke<void>(COMMANDS.microphoneOpenSettings) } : {}),
    // The event carries the `PauseAllResult` of the Rust kill switch; Desktop handlers may read it.
    onPauseAllRuns: (handler) =>
      listen<unknown>(EVENTS.pauseAllRuns, (event) => (handler as (result: unknown) => void)(event.payload)),
    bridge: createTauriBridge(),
  };
}
