/**
 * Platform adapter types live in `@duckbot/data` (`Platform`, `DesktopBridge`, ...). Desktop
 * implements them in `tauri.ts` (Tauri commands) and `memory.ts` (tests, plain browser).
 */
export type {
  AppInfo,
  BridgeAgent,
  BridgeAllowedFolder,
  BridgeConnection,
  BridgePairingCode,
  BridgePauseAllResult,
  BridgeSession,
  BridgeSessionUpdate,
  BridgeStatus,
  DesktopBridge,
  LaunchAtLogin,
  NotificationInput,
  Platform,
  PlatformKind,
  TokenStore,
} from "@duckbot/data";
