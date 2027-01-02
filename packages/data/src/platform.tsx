import { resolveTheme, type NameDeviceInput, type ResolvedTheme, type ThemeChoice } from "@duckbot/domain";
import { createContext, useContext, type ReactNode } from "react";
import type { ApiClient, AuthStrategy } from "./client";

/**
 * Platform adapter seam (docs/architecture/monorepo.md "Inject platform APIs through adapters").
 * Each app supplies one implementation: web (`createBrowserPlatform`), Desktop (Tauri, in
 * `apps/desktop`), and mobile (Expo). `@duckbot/features` reads it from context only and never
 * imports Tauri or Expo. Names match `apps/desktop/src/platform/types.ts`.
 */

export type PlatformKind = "web" | "desktop" | "mobile";

/** Secure storage for the Better Auth bearer token (OS Keychain on Desktop, SecureStore on mobile). */
export interface TokenStore {
  getToken(): Promise<string | null>;
  setToken(token: string): Promise<void>;
  clearToken(): Promise<void>;
}

export interface NotificationInput {
  title: string;
  body?: string;
  /**
   * M8: a "Needs you" Approval. Desktop (macOS) shows `Approve` and `Deny` buttons; the pressed
   * button comes back through `onNotificationAction`. The answer still goes to the server.
   */
  approval?: { deskItemId: string; bot: string };
  /** Desktop: a click opens this Desk item. It comes back through `onNotificationAction` as `open`. */
  deskItemId?: string;
}

/** A button or a click of the User on a native notification (Desktop). A click is always `open`. */
export interface NotificationAction {
  deskItemId: string;
  /** Empty for a click on a notification without buttons. */
  bot: string;
  action: "approve" | "deny" | "open";
}

/** The real state in the system. `blocked`: the User or a rule of the system turned it off there. */
export interface LaunchAtLoginStatus {
  state: "on" | "off" | "blocked";
  /** For the reason, for example `macOS`. */
  system: string;
}

export interface LaunchAtLogin {
  status(): Promise<LaunchAtLoginStatus>;
  setEnabled(enabled: boolean): Promise<void>;
  /** Open the page of the system settings that permits it again. */
  openSettings(): Promise<void>;
}

export interface AppInfo {
  version: string;
  /** Runtime API origin override (Desktop: `DUCKBOT_API_URL` at launch). `null` = use the build value. */
  apiBaseUrl: string | null;
}

export type PushPermission = "default" | "granted" | "denied" | "unsupported";

/** Web Push on this device (web only; Desktop uses native notifications, mobile uses FCM later). */
export interface PushCapability {
  permission(): PushPermission;
  isSubscribed?(): Promise<boolean>;
  /** Ask the browser (only after the first `Needs you` item, never at sign-up) and subscribe. */
  subscribe(vapidPublicKey: string): Promise<{ endpoint: string; keys: { p256dh: string; auth: string } } | null>;
  /** Unsubscribe this browser. Returns the old endpoint to remove on the server. */
  unsubscribe(): Promise<string | null>;
}

export interface PickedChatFile {
  name: string;
  size: number;
  type: string;
  readBase64: () => Promise<string>;
  /** Local preview URI for image thumbnails (Mobile: `file://` or `content://`). */
  previewUri?: string;
}

/** The three choices of the `Add files` drawer (mobile). */
export type ChatFileSource = "photos" | "camera" | "files";

/** The User refused the permission that this picker needs. */
export class PickPermissionError extends Error {
  constructor(readonly source: ChatFileSource) {
    super(`No permission: ${source}`);
    this.name = "PickPermissionError";
  }
}

export type Microphone = (
  interrupt: (reason: "limit" | "microphone") => void,
  maxBytes: number,
) => Promise<{
  /** Save before the recorder removes its temporary file. Omit the callback on discard. */
  stop: (save?: (audio: Blob) => Promise<void>) => Promise<Blob | null>;
  level: () => number;
}>;

export interface SpeechPlayback {
  play(): void;
  pause(): void;
  setRate(speed: number): void;
  position(): { at: number; length: number };
  close(): void;
}

/** Android owns the audio route for the full call. Each reconnect gets a new peer. */
export interface LiveAudio {
  createPeer(): object;
  microphone(): Promise<object>;
  release(): void;
}

export interface Platform {
  prepareLiveCall?: (interrupt: () => void) => Promise<LiveAudio>;
  openSpeech?: (
    audio: Blob,
    notify: (state: "playing" | "paused" | "ended" | "failed") => void,
  ) => Promise<SpeechPlayback>;
  microphone?: Microphone;
  /** Show the Android keyboard after the DOM editor takes focus. */
  showKeyboard?: () => void;
  /** Throws `PickPermissionError` after a refusal. No files: the User closed the picker. */
  pickChatFiles?: (from: ChatFileSource) => Promise<PickedChatFile[]>;
  /** Select one ZIP file for Skill review. A canceled selection returns null. */
  pickSkillArchive?: () => Promise<PickedChatFile | null>;
  kind: PlatformKind;
  saveData?: () => Promise<boolean>;
  /** Desktop uses this selected server for the authenticated API client and Shared Bot links. */
  apiOrigin?: string;
  /**
   * Save a file for the User. `false`: the User closed the picker. Absent on web, where a link with `download` does it.
   * Desktop puts it in Downloads, because its WebView does not save a file from a link on each system.
   */
  saveFile?: (file: { filename: string; mimeType: string; content: string | Blob }) => Promise<boolean>;
  /** Desktop and mobile: the app and the name of this device, for `Where you're logged in`. A browser has no name. */
  thisDevice?: () => Promise<NameDeviceInput>;
  /** `null` on web: web uses the same-origin session cookie. */
  tokens: TokenStore | null;
  /** Native notification. M8 Desktop (macOS): Approve and Deny buttons for `approval`. */
  notify(input: NotificationInput): Promise<void>;
  /** M8 Desktop: notification buttons. Absent where notifications have no actions. */
  onNotificationAction?: (handler: (action: NotificationAction) => void) => Promise<() => void>;
  /** Open an `https:` URL in the system browser (OAuth, docs). Never in the app WebView. */
  openExternal(url: string, purpose?: "mcp"): Promise<void>;
  /**
   * Subscribe to `duckbot://` deep links. Links that arrived before the call (cold start)
   * are delivered first. Returns an unsubscribe function.
   */
  onDeepLink(handler: (url: string) => void): Promise<() => void>;
  appInfo(): Promise<AppInfo>;
  /** Desktop only. Off by default. */
  launchAtLogin: LaunchAtLogin | null;
  /** Desktop tray kill switch ("Pause all Runs"). Subscribe to tray clicks. */
  onPauseAllRuns(handler: () => void): Promise<() => void>;
  /** Web Push (web only). Absent on Desktop and mobile. */
  push?: PushCapability;
  phonePush?: (
    api: Pick<ApiClient, "registerDevice" | "removeDevice" | "reportNotificationDevice">,
    action: "sync" | "enable" | "disable" | "sign-out",
  ) => Promise<"on" | "off" | "denied" | "unsupported">;
  /** Open the notification settings of the system. Mobile only: a web page cannot open them. */
  openNotificationSettings?: () => Promise<void>;
  /**
   * Open the microphone settings of the system. Desktop on macOS and Windows only: Linux has no common page, and a
   * web page cannot open the settings of its browser.
   */
  openMicrophoneSettings?: () => Promise<void>;
  /** Desktop only: the Coding Agent Bridge daemon. Absent on web and mobile. */
  bridge?: DesktopBridge;
  /**
   * M8 Theme: paint `light`, `dark`, or follow the OS (`system`). Web and Desktop toggle `.dark`
   * on `<html>`; mobile calls `Uniwind.setTheme`. Absent = light only.
   */
  applyTheme?: (choice: ThemeChoice) => void;
}

/** Web only: the theme on the screen (`light` or `dark`), for the Worker pages that have no script. */
export const THEME_COOKIE = "duckbot-theme";

/**
 * Theme for a DOM Surface (web, Desktop WebView): `.dark` on `<html>` plus `color-scheme`.
 * `system` follows `prefers-color-scheme` live. Returns the `applyTheme` function.
 */
export function createDocumentTheme(
  doc: Document | undefined = typeof document === "undefined" ? undefined : document,
  media: ((query: string) => MediaQueryList) | undefined = typeof matchMedia === "undefined" ? undefined : matchMedia,
  onPaint?: (theme: ResolvedTheme) => void,
): (choice: ThemeChoice) => void {
  let stop: (() => void) | null = null;
  const paint = (theme: ResolvedTheme) => {
    if (!doc) return;
    doc.documentElement.classList.toggle("dark", theme === "dark");
    doc.documentElement.style.colorScheme = theme;
    doc.documentElement.dataset["theme"] = theme;
    onPaint?.(theme);
  };
  return (choice) => {
    stop?.();
    stop = null;
    const query = media?.("(prefers-color-scheme: dark)");
    paint(resolveTheme(choice, query?.matches ?? false));
    if (choice === "system" && query) {
      const onChange = (e: MediaQueryListEvent) => paint(resolveTheme("system", e.matches));
      query.addEventListener("change", onChange);
      stop = () => query.removeEventListener("change", onChange);
    }
  };
}

// --- Bridge (M3) ------------------------------------------------------------------------------
// Copied from `apps/desktop/src/platform/types.ts` (keep the two in step). Desktop-only seam for
// the Coding Agent Bridge daemon (docs/architecture/bridge-protocol.md). The WebView never sends
// a path, a key, or a relay command: folders come from the native picker in Rust and Pairing
// runs in Rust.

export type BridgeConnection =
  | { state: "unpaired" }
  | { state: "pairing" }
  | { state: "connecting" }
  | { state: "online"; deskConnection?: string | null }
  | { state: "offline"; retry_in_ms: number }
  /** The User removed this Desktop on web; the device key is deleted. Show "Pair again". */
  | { state: "revoked" }
  /** Three signature failures in a row. Show "Pair again". */
  | { state: "pair_again" }
  /** The relay does not support this protocol version. Show "Update Duck Bot". */
  | { state: "update_required" }
  | { state: "replaced" }
  | { state: "stopped" };

export interface BridgeAllowedFolder {
  id: string;
  /** Canonical absolute path. */
  path: string;
  name: string;
  /** Unix ms. */
  addedAt: number;
}

export interface BridgePairingCode {
  /** `ABCD-2345` */
  code: string;
  expiresAt: number;
}

export interface BridgeStatus {
  folderRequest?: import("@duckbot/domain").FolderRequest | null;
  paired: boolean;
  desktopId: string | null;
  deviceName: string;
  connection: BridgeConnection;
  pairing: BridgePairingCode | null;
  pairingError: string | null;
  /** Empty list = `No access`. */
  folders: BridgeAllowedFolder[];
  activeRuns: number;
  apiOrigin: string;
  protocol: number;
}

export type BridgeAgent = "claude-code" | "codex" | "agy" | "opencode";

export interface BridgeSession {
  runId: string;
  agent: BridgeAgent;
  mode: "interactive" | "scheduled";
  auth: "api_key" | "local_login";
  branch: string;
  worktree: string;
  startedAt: number;
  state: "running" | "waiting" | "stopping";
  pid: number;
}

/** `duckbot://bridge-session` payload: the active list, plus the relay event that changed it. */
export interface BridgeSessionUpdate {
  sessions: BridgeSession[];
  /** `session.event` | `session.permission` | `session.done` with the protocol payload. */
  event?: { name: string; payload: Record<string, unknown> };
}

export interface BridgePauseAllResult {
  status: "paused";
  stoppedRuns: string[];
  server: "ok" | "not_available" | "signed_out" | "unreachable" | "failed";
  /** From the server, as in `PauseAllResponse`. */
  computersNotAnswered?: string[];
  botsNotAnswered?: string[];
}

export interface DesktopBridge {
  status(): Promise<BridgeStatus>;
  /** `auto` (default): pair with the signed-in session, else show a code. `code`: always the code. */
  pairStart(method?: "auto" | "code"): Promise<BridgeStatus>;
  pairCancel(): Promise<BridgeStatus>;
  /** Stops Runs, deletes the device key, and clears the folder list (back to `No access`). */
  unpair(): Promise<BridgeStatus>;
  listFolders(): Promise<BridgeAllowedFolder[]>;
  /** Opens the native folder picker. `null` when the User cancels. */
  addFolder(): Promise<BridgeAllowedFolder | null>;
  removeFolder(id: string): Promise<boolean>;
  answerFolder?(desktopId: string, id: string, allow: boolean): Promise<void>;
  listSessions(): Promise<BridgeSession[]>;
  /** Same as tray "Pause all Runs". */
  stopAll(): Promise<BridgePauseAllResult>;
  onDesk?(handler: () => void): Promise<() => void>;
  onStatus(handler: (status: BridgeStatus) => void): Promise<() => void>;
  onSession(handler: (update: BridgeSessionUpdate) => void): Promise<() => void>;
}

const PlatformContext = createContext<Platform | null>(null);

export function PlatformProvider({ platform, children }: { platform: Platform; children: ReactNode }) {
  return <PlatformContext.Provider value={platform}>{children}</PlatformContext.Provider>;
}

export function usePlatformKind() {
  return useContext(PlatformContext)?.kind;
}

export function usePlatform(): Platform {
  const platform = useContext(PlatformContext);
  if (!platform) throw new Error("usePlatform needs <PlatformProvider>");
  return platform;
}

/**
 * Bearer `AuthStrategy` for `createApiClient` from a `TokenStore` (Desktop and mobile). The new
 * token from sign-in or the desktop code exchange is saved; sign-out clears it.
 */
export function createBearerAuth(tokens: TokenStore): Extract<AuthStrategy, { kind: "bearer" }> {
  return {
    kind: "bearer",
    getToken: () => tokens.getToken(),
    onToken: async (token) => {
      if (token) await tokens.setToken(token);
      else await tokens.clearToken();
    },
  };
}

/** Browser implementation: cookies (no token store), Web Notifications, `window.open`. */
export function createBrowserPlatform(options: { version?: string } = {}): Platform {
  const noop = async () => () => {};
  return {
    kind: "web",
    tokens: null,
    async notify(input) {
      if (typeof Notification === "undefined") return;
      if (Notification.permission === "default") await Notification.requestPermission();
      if (Notification.permission === "granted") {
        new Notification(input.title, input.body === undefined ? {} : { body: input.body });
      }
    },
    async openExternal(url) {
      const parsed = new URL(url);
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") throw new Error("Only web links can open");
      window.open(parsed.toString(), "_blank", "noopener,noreferrer");
    },
    onDeepLink: noop,
    async appInfo() {
      return { version: options.version ?? "web", apiBaseUrl: null };
    },
    launchAtLogin: null,
    onPauseAllRuns: noop,
    push: browserPush(),
    applyTheme: createDocumentTheme(undefined, undefined, (theme) => {
      document.cookie = `${THEME_COOKIE}=${theme}; path=/; max-age=31536000; samesite=lax`;
    }),
  };
}

/** Service worker that shows Web Push notifications and handles Approve/Deny (apps/web/public). */
export const PUSH_SERVICE_WORKER_PATH = "/push-sw.js";

function base64UrlToBytes(value: string): Uint8Array<ArrayBuffer> {
  const b64 = value
    .replace(/-/g, "+")
    .replace(/_/g, "/")
    .padEnd(Math.ceil(value.length / 4) * 4, "=");
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

function browserPush(): PushCapability {
  const supported = () =>
    typeof navigator !== "undefined" &&
    "serviceWorker" in navigator &&
    typeof window !== "undefined" &&
    "PushManager" in window &&
    typeof Notification !== "undefined";
  return {
    permission: () => (supported() ? Notification.permission : "unsupported"),
    async isSubscribed() {
      if (!supported() || Notification.permission !== "granted") return false;
      const registration = await navigator.serviceWorker.getRegistration(PUSH_SERVICE_WORKER_PATH);
      return Boolean(await registration?.pushManager.getSubscription());
    },
    async subscribe(vapidPublicKey) {
      if (!supported()) return null;
      const permission =
        Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission;
      if (permission !== "granted") return null;
      const registration = await navigator.serviceWorker.register(PUSH_SERVICE_WORKER_PATH);
      await navigator.serviceWorker.ready;
      const existing = await registration.pushManager.getSubscription();
      const sub =
        existing ??
        (await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: base64UrlToBytes(vapidPublicKey),
        }));
      const json = sub.toJSON() as { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
      if (!json.endpoint || !json.keys?.p256dh || !json.keys.auth) return null;
      return { endpoint: json.endpoint, keys: { p256dh: json.keys.p256dh, auth: json.keys.auth } };
    },
    async unsubscribe() {
      if (!supported()) return null;
      const registration = await navigator.serviceWorker.getRegistration(PUSH_SERVICE_WORKER_PATH);
      const sub = await registration?.pushManager.getSubscription();
      if (!sub) return null;
      await sub.unsubscribe();
      return sub.endpoint;
    },
  };
}
