/**
 * The only Tauri commands and events the SPA uses. Keep this list in sync with
 * `src-tauri/build.rs` (AppManifest) and `src-tauri/capabilities/main.json`.
 */
export const COMMANDS = {
  authGetToken: "auth_get_token",
  authSetToken: "auth_set_token",
  authClearToken: "auth_clear_token",
  appInfo: "app_info",
  checkServer: "check_server",
  cancelServer: "cancel_server",
  useServer: "use_server",
  notify: "notify",
  openExternal: "open_external",
  saveFile: "save_file",
  deepLinkTakePending: "deep_link_take_pending",
  autostartStatus: "autostart_status",
  autostartSetEnabled: "autostart_set_enabled",
  autostartOpenSettings: "autostart_open_settings",
  microphoneOpenSettings: "microphone_open_settings",
  runsPauseAll: "runs_pause_all",
  notifyApproval: "notify_approval",
  appSetTheme: "app_set_theme",
  bridgeStatus: "bridge_status",
  bridgePairStart: "bridge_pair_start",
  bridgePairCancel: "bridge_pair_cancel",
  bridgeUnpair: "bridge_unpair",
  bridgeFoldersList: "bridge_folders_list",
  bridgeFoldersAdd: "bridge_folders_add",
  bridgeFoldersRemove: "bridge_folders_remove",
  bridgeFoldersAnswer: "bridge_folders_answer",
  bridgeSessionsList: "bridge_sessions_list",
  bridgeSessionsStopAll: "bridge_sessions_stop_all",
} as const;

export const EVENTS = {
  deepLink: "duckbot://deep-link",
  pauseAllRuns: "duckbot://pause-all-runs",
  bridgeStatus: "duckbot://bridge-status",
  bridgeDesk: "duckbot://bridge-desk",
  bridgeSession: "duckbot://bridge-session",
  /** M8: a button on a native notification (`src-tauri/src/notify_actions.rs`). */
  notificationAction: "duckbot://notification-action",
} as const;

export type CommandName = (typeof COMMANDS)[keyof typeof COMMANDS];
