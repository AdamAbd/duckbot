import { webSocket } from "@tanstack/ai-client";
import {
  deviceTimeZone,
  KNOWS_CUSTOM_PROVIDERS,
  KNOWS_DATA_DOWNLOAD,
  KNOWS_VENDORS,
  SPEECH_CUT_HEADER,
  type ConversationKind,
  type ModelRef,
  type Transcription,
} from "@duckbot/domain";
import type { z } from "zod";
import {
  API,
  ApiErrorBody,
  AUTH_PATHS,
  AUTH_TOKEN_HEADER,
  CHAT_SOCKET_PATH,
  CHANNEL_SOCKET_PATH,
  GROUP_SOCKET_PATH,
  buildPath,
  type ApiErrorCode,
  type RouteBody,
  type RouteName,
  type RouteResponse,
} from "./contract";

/**
 * Platform-neutral API client. Works on web (cookie), Tauri Desktop (bearer from the OS
 * keyring), and Expo (bearer from SecureStore). Never imports TanStack Start server functions.
 */

export type AuthStrategy =
  /** Web: same-origin session cookie. */
  | { kind: "cookie" }
  /** Desktop and mobile: `Authorization: Bearer <token>` from Better Auth `bearer()`. */
  | {
      kind: "bearer";
      getToken: () => string | null | Promise<string | null>;
      /** Called with the new token after sign-in or sign-up (store it in keyring/SecureStore). */
      onToken?: (token: string | null) => void | Promise<void>;
    };

/** The position belongs to this exact HTTP answer. A replaced or discarded answer cannot advance it. */
export const CHAT_POSITION_HEADER = "x-duckbot-position";
const positions = new WeakMap<object, number>();
export function withChatPosition<T extends object>(data: T, position: number): T {
  positions.set(data, position);
  return data;
}
export function chatPosition(data: unknown) {
  return data && typeof data === "object" ? positions.get(data) : undefined;
}

export interface ApiClientOptions {
  /** API origin, for example `https://duckbot.example` or `""` for same-origin web. */
  baseUrl: string;
  auth: AuthStrategy;
  fetch?: typeof fetch;
  /** WebSocket implementation (tests, React Native). Defaults to `globalThis.WebSocket`. */
  WebSocketImpl?: typeof WebSocket;
  /** For uploads. Defaults to `globalThis.XMLHttpRequest`, but not with a custom `fetch` (mobile and tests). */
  XMLHttpRequestImpl?: typeof XMLHttpRequest;
}

export interface UploadOptions {
  /** Bytes of the request that left this device. Not called when the platform cannot tell. */
  onProgress?: (sent: number, total: number) => void;
  signal?: AbortSignal;
}

/** `ApiError.details.reason` of a sensitive request with a sign-in that is more than one day old. */
export const CONFIRM_SIGN_IN = "confirm_sign_in";

/** `ApiError.details.reason` of each request in an account that the User deleted. `finalDate` has the date. */
export const ACCOUNT_STOPPED = "account_stopped";

/** `ApiError.details.reason` of `Keep account` at and after the final date. */
export const ACCOUNT_REMOVED_SOON = "account_removed_soon";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ApiErrorCode,
    message: string,
    readonly details: Pick<ApiErrorBody["error"], "retryAfterSeconds" | "reason" | "finalDate"> = {},
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/** The final date, when an account that the User deleted refuses the request. */
export function stoppedUntil(error: unknown): string | null {
  if (!(error instanceof ApiError) || error.details.reason !== ACCOUNT_STOPPED) return null;
  return error.details.finalDate ?? null;
}

/** The server gives no access with this session: it ended, or the User deleted the account. */
export const isSignedOut = (error: unknown): boolean =>
  error instanceof ApiError && (error.status === 401 || error.details.reason === ACCOUNT_STOPPED);

type CallArgs<N extends RouteName> = {
  signal?: AbortSignal;
  params?: Record<string, string>;
  query?: Record<string, string | undefined>;
} & (RouteBody<N> extends undefined ? { body?: undefined } : { body: RouteBody<N> });

export interface SignUpInput {
  name: string;
  email: string;
  password: string;
  /** IANA timezone of the new User. Default: the timezone of this device. */
  timezone?: string;
}
export interface SignInInput {
  email: string;
  password: string;
  /** M7: the signed OAuth query of an MCP Control Plane sign-in (`/sign-in?...&sig=`). */
  oauthQuery?: string;
}

/**
 * The signed OAuth query on a sign-in or consent page (Better Auth `oauth_query`): only the
 * parameters the server signed, plus `sig`. Undefined when the page has no signed query.
 */
export function signedOAuthQuery(search: string): string | undefined {
  const params = new URLSearchParams(search);
  if (!params.has("sig")) return undefined;
  const names = new Set(params.getAll("ba_param"));
  if (names.size === 0) return undefined;
  const out = new URLSearchParams();
  for (const [k, v] of params.entries()) if (k === "sig" || k === "ba_param" || names.has(k)) out.append(k, v);
  return out.toString();
}
export interface SessionInfo {
  user: { id: string; name: string; email: string };
  session: { id: string; expiresAt: string };
}

/** The conversation that has a file: the slug of a Bot, `group:<id>`, or `channel:<slug>`. */
export type ChatFilePlace = string;

function placeParams(place: ChatFilePlace): { bot?: string; group?: string; channel?: string } {
  const [kind, id] = place.split(":");
  if (id && kind === "group") return { group: id };
  if (id && kind === "channel") return { channel: id };
  return { bot: place };
}

function chatFilesPath(place: ChatFilePlace): string {
  const params = placeParams(place);
  const { path } = params.group ? API.groupFile : params.channel ? API.channelFile : API.chatFile;
  return buildPath(path, params as Record<string, string>);
}

/** Their answers have the ID of a vendor. The server must know that this app reads each one. */
const VENDOR_ROUTES: ReadonlySet<RouteName> = new Set([
  "listSecrets",
  "getModelFavorites",
  "setModelFavorite",
  "getUsage",
]);

/** Their answers have the provider list. */
const PROVIDER_ROUTES: ReadonlySet<RouteName> = new Set([
  "listVendors",
  "addVendor",
  "updateVendor",
  "removeVendor",
  "addCustomProvider",
  "changeCustomProvider",
]);

export function createApiClient(options: ApiClientOptions) {
  const doFetch = options.fetch ?? ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init));
  const base = options.baseUrl.replace(/\/$/, "");

  async function headers(extra?: HeadersInit): Promise<Headers> {
    const h = new Headers(extra);
    if (options.auth.kind === "bearer") {
      const token = await options.auth.getToken();
      if (token) h.set("authorization", `Bearer ${token}`);
    }
    return h;
  }

  async function raw(path: string, init: RequestInit = {}): Promise<Response> {
    const h = await headers(init.headers);
    if (init.body !== undefined && !h.has("content-type")) h.set("content-type", "application/json");
    return doFetch(`${base}${path}`, {
      ...init,
      headers: h,
      credentials: options.auth.kind === "cookie" ? "include" : "omit",
    });
  }

  async function parseError(res: Response): Promise<ApiError> {
    const body = ApiErrorBody.safeParse(await res.json().catch(() => null));
    if (body.success) {
      const { code, message, ...details } = body.data.error;
      return new ApiError(res.status, code, message, details);
    }
    const code: ApiErrorCode = res.status === 401 ? "unauthorized" : res.status === 404 ? "not_found" : "internal";
    return new ApiError(res.status, code, `Request failed with ${res.status}`);
  }

  /** The bytes of a private file. Never from a cache: the next User of this browser must not get it. */
  async function blob(path: string): Promise<Blob> {
    const res = await raw(path, { method: "GET", cache: "no-store" });
    if (!res.ok) throw await parseError(res);
    return res.blob();
  }

  async function call<N extends RouteName>(name: N, args: CallArgs<N> = {} as CallArgs<N>): Promise<RouteResponse<N>> {
    const def = API[name];
    let path = buildPath(def.path, args.params);
    const query = Object.entries(args.query ?? {}).filter((e): e is [string, string] => e[1] !== undefined);
    if (VENDOR_ROUTES.has(name) || PROVIDER_ROUTES.has(name)) query.push([KNOWS_VENDORS.name, KNOWS_VENDORS.value]);
    if (PROVIDER_ROUTES.has(name)) query.push([KNOWS_CUSTOM_PROVIDERS.name, KNOWS_CUSTOM_PROVIDERS.value]);
    if (query.length > 0) path += `?${new URLSearchParams(query).toString()}`;
    const res = await raw(path, {
      method: def.method,
      ...(name === "changeEmailConnection" || name === "changeTelegramConnection"
        ? { redirect: "manual" as const, cache: "no-store" as const }
        : {}),
      ...(args.signal ? { signal: args.signal } : {}),
      body: args.body === undefined ? undefined : JSON.stringify(args.body),
    });
    if (!res.ok) throw await parseError(res);
    const result = (def.response as z.ZodType).parse(await res.json()) as RouteResponse<N>;
    const position = res.headers.get(CHAT_POSITION_HEADER);
    if (position && /^\d+$/.test(position) && result && typeof result === "object")
      positions.set(result, Number(position));
    return result;
  }

  /** For a request before sign-in. It does not read the Keychain, and sends no session. */
  async function callAsGuest<N extends RouteName>(name: N, body?: RouteBody<N>): Promise<RouteResponse<N>> {
    const def = API[name];
    const res = await doFetch(base + def.path, {
      method: def.method,
      credentials: "omit",
      ...(body === undefined
        ? {}
        : { headers: { "content-type": "application/json" }, body: JSON.stringify(body), cache: "no-store" }),
    });
    if (!res.ok) throw await parseError(res);
    return (def.response as z.ZodType).parse(await res.json()) as RouteResponse<N>;
  }

  /**
   * Upload with `XMLHttpRequest`: `fetch` tells the bytes sent in no browser, and the WebViews of Tauri and
   * React Native both have `xhr.upload`.
   */
  async function upload(path: string, body: string, { onProgress, signal }: UploadOptions): Promise<Response> {
    const Xhr = options.XMLHttpRequestImpl ?? (options.fetch ? undefined : globalThis.XMLHttpRequest);
    if (!Xhr) return raw(path, { method: "POST", body, ...(signal ? { signal } : {}) });
    const h = await headers({ "content-type": "application/json" });
    return new Promise((resolve, reject) => {
      const xhr = new Xhr();
      const abort = () => xhr.abort();
      const fail = (message: string) => () => {
        signal?.removeEventListener("abort", abort);
        reject(new TypeError(message));
      };
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable && event.total > 0) onProgress?.(event.loaded, event.total);
      };
      xhr.onload = () => {
        signal?.removeEventListener("abort", abort);
        resolve(new Response(xhr.responseText, { status: xhr.status }));
      };
      xhr.onerror = fail("Network request failed");
      xhr.onabort = fail("Upload stopped");
      xhr.open("POST", `${base}${path}`);
      xhr.withCredentials = options.auth.kind === "cookie";
      h.forEach((value, name) => xhr.setRequestHeader(name, value));
      if (signal?.aborted) return fail("Upload stopped")();
      signal?.addEventListener("abort", abort);
      xhr.send(body);
    });
  }

  async function storeToken(res: Response, required: boolean) {
    if (options.auth.kind !== "bearer") return;
    const token = res.headers.get(AUTH_TOKEN_HEADER);
    if (required && !token) throw new Error("Missing session token");
    if (token) await options.auth.onToken?.(token);
  }

  async function authPost(path: string, body: unknown): Promise<unknown> {
    const res = await raw(path, { method: "POST", body: JSON.stringify(body) });
    if (!res.ok) {
      const data = (await res.json().catch(() => null)) as { message?: string; code?: string } | null;
      throw new ApiError(
        res.status,
        res.status === 401 ? "unauthorized" : "bad_request",
        data?.message ?? "Auth failed",
        data?.code === "SESSION_NOT_FRESH" ? { reason: CONFIRM_SIGN_IN } : {},
      );
    }
    await storeToken(res, path === AUTH_PATHS.signInEmail || path === AUTH_PATHS.signUpEmail);
    return res.json().catch(() => null);
  }

  /** `ws(s)://` URL of a Bot's chat socket. */
  function chatSocketUrl(bot: string, ticket?: string): string {
    const origin = base || (typeof location !== "undefined" ? location.origin : "");
    const url = new URL(buildPath(CHAT_SOCKET_PATH, { bot }), origin);
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    if (ticket) url.searchParams.set("ticket", ticket);
    return url.toString();
  }

  const channelPage = (channel: string, page?: string) =>
    call("channelState", { params: { channel }, query: { page } });
  const groupPage = (group: string, page?: string) => call("groupState", { params: { group }, query: { page } });
  return {
    call,
    raw,
    chatSocketUrl,

    // ---- Auth (Better Auth endpoints) ----
    signUpEmail: (input: SignUpInput) =>
      authPost(AUTH_PATHS.signUpEmail, { ...input, timezone: input.timezone ?? deviceTimeZone() }),
    signInEmail: ({ oauthQuery, ...input }: SignInInput) =>
      authPost(AUTH_PATHS.signInEmail, oauthQuery ? { ...input, oauth_query: oauthQuery } : input) as Promise<{
        url?: string;
        redirect?: boolean;
      } | null>,
    /** Google and GitHub; the server enables each provider only when its env vars exist. */
    listAccounts: async () => {
      const res = await raw(AUTH_PATHS.listAccounts, { method: "GET" });
      if (!res.ok) throw new Error("Could not load sign-in methods.");
      return ((await res.json()) as { id: string; providerId: string; accountId: string }[]).map(
        ({ id, providerId, accountId }) => ({
          accountId,
          id,
          providerId,
        }),
      );
    },
    // Only the display label enters the query cache. The provider profile stays local.
    accountLabel: async (id: string, provider: "google" | "github") => {
      const res = await raw(AUTH_PATHS.accountInfo + "?accountId=" + encodeURIComponent(id), {
        method: "GET",
        cache: "no-store",
      });
      if (!res.ok) return null;
      const profile = (await res.json()) as {
        account?: { id: string; providerId: string };
        user?: { email?: string | null };
        data?: { login?: string };
      };
      if (profile.account?.id !== id || profile.account.providerId !== provider) return null;
      const login = profile.data?.login;
      if (provider === "github" && typeof login === "string" && login.trim()) return "@" + login.trim();
      const email = profile.user?.email;
      return typeof email === "string" && email.trim() ? email.trim() : null;
    },
    unlinkAccount: (accountId: string) => authPost(AUTH_PATHS.unlinkAccount, { accountId }),
    setPassword: (newPassword: string) => call("setPassword", { body: { newPassword } }),
    changePassword: (body: RouteBody<"changePassword">) => call("changePassword", { body }),
    listDevices: () => call("listDevices"),
    logOutDevice: (id: string) => call("logOutDevice", { params: { id } }),
    logOutOtherDevices: () => call("logOutOtherDevices"),
    nameDevice: (body: RouteBody<"nameDevice">) => call("nameDevice", { body }),
    getPasswordReset: () => callAsGuest("getPasswordReset"),
    requestPasswordReset: (email: string) => callAsGuest("requestPasswordReset", { email }),
    checkPasswordReset: (token: string) => callAsGuest("checkPasswordReset", { token }),
    resetPassword: (body: RouteBody<"resetPassword">) => callAsGuest("resetPassword", body),
    /** Rejects with the reason `CONFIRM_SIGN_IN` when the User must confirm first. */
    checkSignIn: () => call("checkSignIn"),
    confirmPassword: (password: string) => call("confirmPassword", { body: { password } }),
    confirmProvider: (provider: "google" | "github", returnTo: string) =>
      call("confirmProvider", { body: { provider, returnTo } }),
    linkSocial: (provider: "google" | "github", callbackURL: string) =>
      authPost(AUTH_PATHS.linkSocial, {
        provider,
        callbackURL,
        errorCallbackURL: `${callbackURL}&linkFailed=${provider}`,
        disableRedirect: true,
      }) as Promise<{ url?: string }>,
    signInSocial: (provider: "google" | "github", callbackURL: string) =>
      authPost(AUTH_PATHS.signInSocial, {
        provider,
        callbackURL,
        // Used only when this sign-in creates the User.
        additionalData: { timezone: deviceTimeZone() },
      }) as Promise<{ url?: string; redirect?: boolean }>,
    async signOut() {
      await authPost(AUTH_PATHS.signOut, {});
      if (options.auth.kind === "bearer") await options.auth.onToken?.(null);
    },
    async getSession(): Promise<SessionInfo | null> {
      const res = await raw(AUTH_PATHS.getSession, { method: "GET" });
      if (!res.ok) return null;
      return (await res.json()) as SessionInfo | null;
    },

    // ---- Files of a chat ----
    async uploadChatFile(place: ChatFilePlace, body: RouteBody<"uploadChatFile">, options: UploadOptions = {}) {
      const res = await upload(chatFilesPath(place), JSON.stringify(body), options);
      if (!res.ok) throw await parseError(res);
      return API.uploadChatFile.response.parse(await res.json());
    },
    removeChatFile(place: ChatFilePlace, id: string) {
      const { group, channel, bot } = placeParams(place);
      const body = { id };
      if (group) return call("removeGroupFile", { params: { group }, body });
      if (channel) return call("removeChannelFile", { params: { channel }, body });
      return call("removeChatFile", { params: { bot: bot! }, body });
    },
    /** The bytes of a file. Never open them as a page: they come from a User. */
    async chatFile(place: ChatFilePlace, id: string): Promise<Blob> {
      return blob(`${chatFilesPath(place)}?id=${encodeURIComponent(id)}`);
    },

    liveTools: (bot: string) => call("liveTools", { params: { bot } }),
    liveAction: (bot: string, body: RouteBody<"liveAction">) => call("liveAction", { params: { bot }, body }),
    liveToken: (bot: string, words?: string) =>
      call("liveToken", { params: { bot }, body: words !== undefined ? { words } : undefined }),
    saveCall: (bot: string, words: string, details?: RouteBody<"saveCall">["call"]) =>
      call("saveCall", { params: { bot }, body: { words, call: details } }),
    /** The words of a recording. The Transcription Model of this Bot writes them, and no server stores the audio. */
    async transcribe(bot: string, audio: Blob, signal?: AbortSignal): Promise<Transcription> {
      const res = await raw(buildPath(API.transcribe.path, { bot }), {
        method: "POST",
        headers: { "content-type": audio.type },
        body: audio,
        ...(signal ? { signal } : {}),
      });
      if (!res.ok) throw await parseError(res);
      return API.transcribe.response.parse(await res.json());
    },

    /**
     * The audio of one saved reply of a Bot. The server reads the text itself, and stores no audio. `cut`: only the
     * first part, because the reply is long.
     */
    async readAloud(place: ChatFilePlace, id: string, signal?: AbortSignal): Promise<{ audio: Blob; cut: boolean }> {
      const params = placeParams(place);
      const { path } = params.group ? API.readGroupReply : params.channel ? API.readChannelReply : API.readAloud;
      const res = await raw(buildPath(path, { ...(params as Record<string, string>), id }), {
        method: "POST",
        cache: "no-store",
        ...(signal ? { signal } : {}),
      });
      if (!res.ok) throw await parseError(res);
      return { audio: await res.blob(), cut: res.headers.get(SPEECH_CUT_HEADER) === "1" };
    },
    listPictureOptions: ({ vendor, model }: ModelRef) => call("listPictureOptions", { query: { vendor, model } }),
    listSpeechVoices: ({ vendor, model }: ModelRef) => call("listSpeechVoices", { query: { vendor, model } }),

    // ---- Typed routes ----
    health: () => call("health"),
    me: () => call("me"),
    userActivity: () => call("userActivity"),
    updateMe: (body: RouteBody<"updateMe">) => call("updateMe", { body }),
    /** The picture of the User. `id` is `User.picture`. */
    async accountPicture(id: string): Promise<Blob> {
      return blob(`${API.accountPicture.path}?id=${encodeURIComponent(id)}`);
    },
    /** The server examines the bytes. It ignores the name and the type. */
    async setAccountPicture(picture: Blob): Promise<RouteResponse<"setAccountPicture">> {
      const { path, method, response } = API.setAccountPicture;
      const res = await raw(path, {
        method,
        headers: { "content-type": picture.type || "application/octet-stream" },
        body: picture,
      });
      if (!res.ok) throw await parseError(res);
      return response.parse(await res.json());
    },
    removeAccountPicture: () => call("removeAccountPicture"),
    getDataDownload: () => call("dataDownload"),
    startDataDownload: () => call("startDataDownload"),
    stopDataDownload: (id: string) => call("stopDataDownload", { query: { id } }),
    /** Address of the ZIP file, for the browser. It can be much larger than the memory, so nothing here reads it. */
    dataDownloadUrl: (id: string) => `${base}${API.dataDownloadFile.path}?id=${encodeURIComponent(id)}`,
    getAccountDeletion: () => call("accountDeletion"),
    /** Stops the account at once, and ends this session. */
    async deleteAccount(email: string) {
      const answer = await call("deleteAccount", { body: { email } });
      if (options.auth.kind === "bearer") await options.auth.onToken?.(null);
      return answer;
    },
    keepAccount: () => call("keepAccount"),
    listBots: () => call("listBots"),
    getBot: (bot: string) => call("getBot", { params: { bot } }),
    setReaction: (bot: string, id: string, emoji: string | null) =>
      call("setReaction", { params: { bot, id }, body: { emoji } }),
    makePictureAgain: (bot: string, id: string, attempt: number) =>
      call("makePictureAgain", { params: { bot, id }, body: { attempt } }),
    closePicture: (bot: string, id: string) => call("closePicture", { params: { bot, id } }),
    listMessages: (bot: string, thread?: string, page?: string) =>
      call("listMessages", { params: { bot }, query: { thread, page } }),
    wsTicket: (bot: string) => call("wsTicket", { params: { bot } }),
    listApprovals: (bot: string, status?: string) => call("listApprovals", { params: { bot }, query: { status } }),
    resolveApproval: (bot: string, id: string, body: RouteBody<"resolveApproval">) =>
      call("resolveApproval", { params: { bot, id }, body }),
    listSecrets: () => call("listSecrets"),
    saveSecret: (body: RouteBody<"saveSecret">) => call("saveSecret", { body }),
    deleteSecret: (id: string, keepValue = false) =>
      call("deleteSecret", { params: { id }, query: { keepValue: keepValue ? "1" : undefined } }),
    getSecretRequest: (id: string) => call("getSecretRequest", { params: { id } }),
    getModelSlots: () => call("getModelSlots"),
    setModelSlots: (body: RouteBody<"setModelSlots">) => call("setModelSlots", { body }),
    getModelCatalog: () => call("getModelCatalog"),
    getModelFavorites: () => call("getModelFavorites"),
    setModelFavorite: (body: RouteBody<"setModelFavorite">) => call("setModelFavorite", { body }),

    // ---- Turns, Runs, Bot settings ----
    listTurns: (bot: string, thread?: string, page?: string) =>
      call("listTurns", { params: { bot }, query: { thread, page } }),
    listRunTurns: (bot: string, run: string) => call("listTurns", { params: { bot }, query: { run } }),
    activeWork: (bot: string) => call("activeWork", { params: { bot } }),
    stopRun: (bot: string, runId: string) => call("stopRun", { params: { bot, runId } }),
    pauseAll: () => call("pauseAll"),
    getShare: (bot: string) => call("getShare", { params: { bot } }),
    copyUpdate: (bot: string, body: RouteBody<"copyUpdate">) => call("copyUpdate", { params: { bot }, body }),
    changeShare: (bot: string, body: RouteBody<"changeShare">) => call("changeShare", { params: { bot }, body }),
    readyBots: () => call("readyBots"),
    addReadyBot: (body: RouteBody<"addReadyBot">) => call("addReadyBot", { body }),
    addCopy: (id: string, body: RouteBody<"addCopy">) => call("addCopy", { params: { id }, body }),
    readShare: (id: string) => call("readShare", { params: { id } }),
    getBotSettings: (bot: string) => call("getBotSettings", { params: { bot } }),
    allowAppAccount: (bot: string, body: RouteBody<"allowAppAccount">) =>
      call("allowAppAccount", { params: { bot }, body }),
    updateBotSettings: (bot: string, body: RouteBody<"updateBotSettings">) =>
      call("updateBotSettings", { params: { bot }, body }),
    updatePolicy: (bot: string, body: RouteBody<"updatePolicy">) => call("updatePolicy", { params: { bot }, body }),
    setBotBrain: (bot: string, body: RouteBody<"setBotBrain">) => call("setBotBrain", { params: { bot }, body }),
    suggestions: (bot: string, trigger: "@" | "/", q?: string) =>
      call("suggestions", { params: { bot }, query: { trigger, q } }),

    // ---- Desk, Usage, onboarding ----
    listDesk: (filter: { bot?: string; type?: string; desktop?: "1"; deskConnection?: string } = {}) =>
      call("listDesk", { query: { ...filter, [KNOWS_DATA_DOWNLOAD.name]: KNOWS_DATA_DOWNLOAD.value } }),
    getUsage: (days?: number, ring = false) =>
      call("getUsage", {
        query: { ring: ring ? "1" : undefined, days: days === undefined ? undefined : String(days) },
      }),
    dismissDeskItem: (id: string) => call("dismissDeskItem", { params: { id } }),
    getDeskItem: (id: string) => call("getDeskItem", { params: { id } }),
    getOnboarding: () => call("getOnboarding"),

    // ---- Memory ----
    memorySummary: (bot: string) => call("memorySummary", { params: { bot } }),
    getProfile: (bot: string) => call("getProfile", { params: { bot } }),
    setProfileEntry: (bot: string, body: RouteBody<"setProfileEntry">) =>
      call("setProfileEntry", { params: { bot }, body }),
    listProposals: (bot: string, status?: string) => call("listProposals", { params: { bot }, query: { status } }),
    resolveProposal: (bot: string, id: string, approved: boolean) =>
      call("resolveProposal", { params: { bot, id }, body: { approved } }),
    listLongTerm: (bot: string, q?: string) => call("listLongTerm", { params: { bot }, body: { q } }),
    addLongTerm: (bot: string, content: string) => call("addLongTerm", { params: { bot }, body: { content } }),
    updateLongTerm: (bot: string, id: string, content: string) =>
      call("updateLongTerm", { params: { bot, id }, body: { content } }),
    /** M5: share a Long-term Memory with every Bot of the User (or make it private again). */
    shareLongTerm: (bot: string, id: string, shared: boolean) =>
      call("updateLongTerm", { params: { bot, id }, body: { shared } }),
    deleteLongTerm: (bot: string, id: string) => call("deleteLongTerm", { params: { bot, id } }),
    memoryChangelog: (bot: string, filter: { run?: string; limit?: number } = {}) =>
      call("memoryChangelog", {
        params: { bot },
        query: { run: filter.run, limit: filter.limit === undefined ? undefined : String(filter.limit) },
      }),
    undoMemoryChange: (bot: string, id: string) => call("undoMemoryChange", { params: { bot, id } }),
    activityLog: (bot: string, query: { day?: string; q?: string } = {}) =>
      call("activityLog", { params: { bot }, body: query }),
    exportMemory: (bot: string, format: "markdown" | "json") =>
      call("exportMemory", { params: { bot }, query: { format } }),
    dreamNow: (bot: string) => call("dreamNow", { params: { bot } }),

    // ---- Routines, Runs, Tasks ----
    listRoutines: (query: { bot?: string; from?: string; to?: string } = {}) => call("listRoutines", { query }),
    getRoutine: (bot: string, id: string) => call("getRoutine", { params: { bot, id } }),
    reviewRoutine: (bot: string, id: string, body: RouteBody<"reviewRoutine">) =>
      call("reviewRoutine", { params: { bot, id }, body }),
    runRoutineNow: (bot: string, id: string) => call("runRoutineNow", { params: { bot, id } }),
    resolveMissedRun: (bot: string, id: string, action: "run" | "skip") =>
      call("resolveMissedRun", { params: { bot, id }, body: { action } }),
    listRuns: (bot: string, query: { routine?: string; limit?: number } = {}) =>
      call("listRuns", {
        params: { bot },
        query: { routine: query.routine, limit: query.limit === undefined ? undefined : String(query.limit) },
      }),
    listTasks: (query: { bot?: string; status?: string; label?: string } = {}) => call("listTasks", { query }),

    // ---- Email Surface (M8) ----
    changeEmailConnection: (body: RouteBody<"changeEmailConnection">) => call("changeEmailConnection", { body }),
    getEmailSettings: () => call("getEmailSettings"),
    updateEmailSettings: (body: RouteBody<"updateEmailSettings">) => call("updateEmailSettings", { body }),

    // ---- Telegram Surface (M27-2) ----
    getTelegramSettings: () => call("getTelegramSettings"),
    changeTelegramConnection: (body: RouteBody<"changeTelegramConnection">) =>
      call("changeTelegramConnection", { body }),
    updateTelegramSettings: (body: RouteBody<"updateTelegramSettings">) => call("updateTelegramSettings", { body }),

    // ---- Notifications ----
    getNotificationSettings: () => call("getNotificationSettings"),
    updateNotificationSettings: (body: RouteBody<"updateNotificationSettings">) =>
      call("updateNotificationSettings", { body }),
    vapidKey: () => call("vapidKey"),
    savePushSubscription: (body: RouteBody<"savePushSubscription">) => call("savePushSubscription", { body }),
    removePushSubscription: (endpoint: string) => call("removePushSubscription", { body: { endpoint } }),
    registerDevice: (body: RouteBody<"registerDevice">) => call("registerDevice", { body }),
    listNotificationDevices: () => call("listNotificationDevices"),
    reportNotificationDevice: (body: RouteBody<"reportNotificationDevice">) =>
      call("reportNotificationDevice", { body }),
    sendTestNotification: () => call("sendTestNotification"),
    switchNotificationDevice: (id: string, enabled: boolean) =>
      call("switchNotificationDevice", { params: { id }, body: { enabled } }),
    removeDevice: (token: string) => call("removeDevice", { body: { token } }),
    applyOnboarding: (body: RouteBody<"applyOnboarding">) => call("applyOnboarding", { body }),

    // ---- Vault v2 ----
    createSecretRequest: (body: RouteBody<"createSecretRequest">) => call("createSecretRequest", { body }),
    cancelSecretRequest: (id: string) => call("cancelSecretRequest", { params: { id } }),
    getVaultStatus: () => call("getVaultStatus"),
    connectInfisical: (body: RouteBody<"connectInfisical">) => call("connectInfisical", { body }),
    disconnectInfisical: () => call("disconnectInfisical"),
    setVaultDefault: (body: RouteBody<"setVaultDefault">) => call("setVaultDefault", { body }),

    // ---- Model vendors ----
    listVendors: () => call("listVendors"),
    addVendor: (body: RouteBody<"addVendor">) => call("addVendor", { body }),
    updateVendor: (vendor: string, body: RouteBody<"updateVendor">) =>
      call("updateVendor", { params: { vendor }, body }),
    removeVendor: (vendor: string) => call("removeVendor", { params: { vendor } }),

    addCustomProvider: (body: RouteBody<"addCustomProvider">) => call("addCustomProvider", { body }),
    changeCustomProvider: (id: string, body: RouteBody<"changeCustomProvider">) =>
      call("changeCustomProvider", { params: { id }, body }),
    cancelCustomProvider: (attempt: string) => call("cancelCustomProvider", { body: { attempt } }),

    // ---- Apps (Composio) ----
    listApps: () => call("listApps"),
    getApp: (toolkit: string) => call("getApp", { params: { toolkit } }),
    refreshApps: () => call("refreshApps"),
    connectApp: (toolkit: string, body?: RouteBody<"connectApp">) => call("connectApp", { params: { toolkit }, body }),
    renameAppAccount: (toolkit: string, account: string, body: RouteBody<"renameAppAccount">) =>
      call("renameAppAccount", { params: { toolkit, account }, body }),
    getAppAccountPauses: (toolkit: string, account: string) =>
      call("getAppAccountPauses", { params: { toolkit, account } }),
    disconnectAppAccount: (toolkit: string, account: string, body: RouteBody<"disconnectAppAccount">) =>
      call("disconnectAppAccount", { params: { toolkit, account }, body }),
    disconnectApp: (toolkit: string) => call("disconnectApp", { params: { toolkit } }),
    getAppsWebhook: () => call("getAppsWebhook"),

    // ---- Custom MCP ----
    listMcpServers: () => call("listMcpServers"),
    addMcpServer: (body: RouteBody<"addMcpServer">) => call("addMcpServer", { body }),
    getMcpSignIn: (id: string) => call("getMcpSignIn", { params: { id } }),
    finishMcpSignIn: (body: RouteBody<"finishMcpSignIn">) => call("finishMcpSignIn", { body }),
    cancelMcpSignIn: (id: string) => call("cancelMcpSignIn", { params: { id } }),
    confirmMcpTools: (id: string, body: RouteBody<"confirmMcpTools">) =>
      call("confirmMcpTools", { params: { id }, body }),
    refreshMcpServer: (id: string) => call("refreshMcpServer", { params: { id } }),
    signInMcpServer: (id: string, body: RouteBody<"signInMcpServer">) =>
      call("signInMcpServer", { params: { id }, body }),
    removeMcpServer: (id: string) => call("removeMcpServer", { params: { id } }),

    // ---- Skills ----
    listSkills: () => call("listSkills"),
    checkSkills: () => call("checkSkills"),
    readSkillFile: (slug: string, path: string) => call("readSkillFile", { params: { slug }, query: { path } }),
    listRepositorySkills: (body: RouteBody<"listRepositorySkills">) => call("listRepositorySkills", { body }),
    reviewSkill: (body: RouteBody<"reviewSkill">) => call("reviewSkill", { body }),
    installSkill: (body: RouteBody<"installSkill">) => call("installSkill", { body }),
    reviewSkillUpdate: (slug: string) => call("reviewSkillUpdate", { params: { slug } }),
    removeSkill: (slug: string) => call("removeSkill", { params: { slug } }),

    // ---- M3: Desktops, Computer, Coding Agent Runs ----
    screen: (body: RouteBody<"screen">, signal?: AbortSignal) =>
      call("screen", { body, ...(signal ? { signal } : {}) }),
    getComputers: (refresh = false) => call("getComputers", { query: { refresh: refresh ? "1" : undefined } }),
    editComputer: (body: RouteBody<"editComputer">) => call("editComputer", { body }),
    computerAction: (
      action:
        | Exclude<
            RouteBody<"computerAction">["action"],
            | "attach"
            | "folder"
            | "add-folder"
            | "remove-folder"
            | "desktop-folder"
            | "remove"
            | "agent"
            | "add-agent"
            | "update-agent"
            | "remove-agent"
          >
        | RouteBody<"computerAction">,
    ) => call("computerAction", { body: typeof action === "string" ? { action } : action }),
    listDesktops: () => call("listDesktops"),
    getDesktop: (desktopId: string) => call("getDesktop", { params: { desktopId } }),
    detectDesktopAgents: (desktopId: string) => call("detectDesktopAgents", { params: { desktopId } }),
    desktopFolder: (desktopId: string, body: RouteBody<"desktopFolder">) =>
      call("desktopFolder", { params: { desktopId }, body }),
    revokeDesktop: (desktopId: string) => call("revokeDesktop", { params: { desktopId } }),
    confirmDesktopPairing: (code: string) => call("confirmDesktopPairing", { body: { code } }),
    /** Desktop daemon side (no auth): start code Pairing and poll it. */
    startDesktopPairing: (body: RouteBody<"startDesktopPairing">) => call("startDesktopPairing", { body }),
    pollDesktopPairing: (pairingId: string) => call("pollDesktopPairing", { params: { pairingId } }),
    autoPairDesktop: (body: RouteBody<"autoPairDesktop">) => call("autoPairDesktop", { body }),
    listCodingRuns: (bot: string, limit?: number | "active", computerId?: string) =>
      call("listCodingRuns", {
        params: { bot },
        query:
          limit === "active" ? { active: "1" } : { computerId, limit: limit === undefined ? undefined : String(limit) },
      }),
    startCodingRun: (bot: string, body: RouteBody<"startCodingRun">) =>
      call("startCodingRun", { params: { bot }, body }),
    getCodingRun: (bot: string, id: string) => call("getCodingRun", { params: { bot, id } }),
    stopCodingRun: (bot: string, id: string) => call("stopCodingRun", { params: { bot, id } }),
    sendCodingInput: (bot: string, id: string, text: string) =>
      call("sendCodingInput", { params: { bot, id }, body: { text } }),

    // ---- M5 Multi-Bot ----
    createBot: (body: RouteBody<"createBot">) => call("createBot", { body }),
    updateBot: (bot: string, body: RouteBody<"updateBot">) => call("updateBot", { params: { bot }, body }),
    exportBot: (bot: string) => call("exportBot", { params: { bot } }),
    deleteBot: (bot: string, id?: string) => call("deleteBot", { params: { bot }, query: { id } }),
    pauseBot: (bot: string, paused: boolean) => call("pauseBot", { params: { bot }, body: { paused } }),
    listDelegations: (bot: string) => call("listDelegations", { params: { bot } }),
    delegationAction: (bot: string, id: string, body: RouteBody<"delegationAction">) =>
      call("delegationAction", { params: { bot, id }, body }),

    // ---- M20 Conversation list ----
    listConversations: () => call("listConversations"),
    readConversation: (kind: ConversationKind, id: string, upTo: string) =>
      call("readConversation", { params: { kind, id }, body: { upTo } }),

    // ---- M6 Groups ----
    listGroups: () => call("listGroups"),
    createGroup: (body: RouteBody<"createGroup">) => call("createGroup", { body }),
    getGroup: (group: string) => call("getGroup", { params: { group } }),
    updateGroup: (group: string, body: RouteBody<"updateGroup">) => call("updateGroup", { params: { group }, body }),
    deleteGroup: (group: string) => call("deleteGroup", { params: { group } }),
    groupPage,
    groupState: async (group: string, page?: string) => {
      const state = await groupPage(group, page);
      // An older server includes the directory entry in the full state.
      return Object.assign(state, { group: state.group ?? (await call("getGroup", { params: { group } })) });
    },
    postGroupMessage: (
      group: string,
      text: string,
      idempotencyKey?: string,
      attachments?: RouteBody<"postGroupMessage">["attachments"],
      quote?: RouteBody<"postGroupMessage">["quote"],
    ) => call("postGroupMessage", { params: { group }, body: { text, idempotencyKey, attachments, quote } }),
    setGroupReaction: (group: string, id: string, emoji: string | null) =>
      call("setGroupReaction", { params: { group, id }, body: { emoji } }),
    continueGroup: (group: string, rounds = 3) => call("continueGroup", { params: { group }, body: { rounds } }),
    summarizeGroup: (group: string) => call("summarizeGroup", { params: { group } }),

    // ---- M6 Channels ----
    listChannels: () => call("listChannels"),
    createChannel: (body: RouteBody<"createChannel">) => call("createChannel", { body }),
    getChannel: (channel: string) => call("getChannel", { params: { channel } }),
    updateChannel: (channel: string, body: RouteBody<"updateChannel">) =>
      call("updateChannel", { params: { channel }, body }),
    deleteChannel: (channel: string) => call("deleteChannel", { params: { channel } }),
    channelPage,
    channelState: async (channel: string, page?: string) => {
      const state = await channelPage(channel, page);
      // An older server includes the directory entry in the full state.
      return Object.assign(state, { channel: state.channel ?? (await call("getChannel", { params: { channel } })) });
    },
    postThread: (channel: string, body: RouteBody<"postThread">) => call("postThread", { params: { channel }, body }),
    getThread: (channel: string, thread: string, page?: string) =>
      call("getThread", { params: { channel, thread }, query: { page } }),
    postReply: (channel: string, thread: string, body: RouteBody<"postReply">) =>
      call("postReply", { params: { channel, thread }, body }),
    setChannelReaction: (channel: string, id: string, emoji: string | null) =>
      call("setChannelReaction", { params: { channel, id }, body: { emoji } }),
    setThreadLabels: (channel: string, thread: string, labels: Record<string, string>) =>
      call("setThreadLabels", { params: { channel, thread }, body: { labels } }),
    continueThread: (channel: string, thread: string, rounds = 3) =>
      call("continueThread", { params: { channel, thread }, body: { rounds } }),
    setChannelSubscriptions: (channel: string, member: string, body: RouteBody<"setChannelSubscriptions">) =>
      call("setChannelSubscriptions", { params: { channel, member }, body }),

    // ---- M6 Reports ----
    // ---- M7 Kanban, Task detail, MCP Control Plane ----
    createTask: (body: RouteBody<"createTask">) => call("createTask", { body }),
    getTask: (task: string) => call("getTask", { params: { task } }),
    updateTask: (task: string, body: RouteBody<"updateTask">) => call("updateTask", { params: { task }, body }),
    moveTask: (task: string, body: RouteBody<"moveTask">) => call("moveTask", { params: { task }, body }),
    releaseTask: (task: string) => call("releaseTask", { params: { task } }),
    linkTaskThread: (task: string, body: RouteBody<"linkTaskThread">) =>
      call("linkTaskThread", { params: { task }, body }),
    unlinkTaskThread: (task: string) => call("unlinkTaskThread", { params: { task } }),
    listAgents: () => call("listAgents"),
    revokeAgent: (clientId: string) => call("revokeAgent", { params: { clientId } }),
    consentInfo: (query: { client_id: string; scope?: string }) => call("consentInfo", { query }),
    decideConsent: (body: RouteBody<"decideConsent">) => call("decideConsent", { body }),
    listReports: () => call("listReports"),
    getReport: (id: string) => call("getReport", { params: { id } }),
    revokeReport: (id: string) => call("revokeReport", { params: { id } }),

    /**
     * M6: Group or Channel socket. Server-to-client sync events only (`duckbot.group-updated`,
     * `duckbot.channel-updated`); Surfaces refetch over HTTP. Bearer clients get a ticket first.
     */
    async surfaceSocketUrl(kind: "group" | "channel", key: string): Promise<string> {
      const ticket =
        options.auth.kind === "bearer"
          ? (
              await (kind === "group"
                ? call("groupWsTicket", { params: { group: key } })
                : call("channelWsTicket", { params: { channel: key } }))
            ).ticket
          : undefined;
      const origin = base || (typeof location !== "undefined" ? location.origin : "");
      const path =
        kind === "group"
          ? buildPath(GROUP_SOCKET_PATH, { group: key })
          : buildPath(CHANNEL_SOCKET_PATH, { channel: key });
      const url = new URL(path, origin);
      url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
      if (ticket) url.searchParams.set("ticket", ticket);
      return url.toString();
    },

    /** M6: open the Group or Channel socket (platform WebSocket, or `WebSocketImpl`). */
    async openSurfaceSocket(kind: "group" | "channel", key: string): Promise<WebSocket> {
      const Impl = options.WebSocketImpl ?? globalThis.WebSocket;
      const url = await this.surfaceSocketUrl(kind, key);
      return new Impl(url);
    },

    // ---- Desktop / mobile OAuth (system browser, single-use code) ----
    desktopAuthProviders: () => callAsGuest("desktopAuthProviders"),
    /** URL to open in the system browser. It ends at `duckbot://auth/callback?code&state`. */
    desktopSignInUrl(provider: "google" | "github", state: string, surface?: "desktop"): string {
      const origin = base || (typeof location !== "undefined" ? location.origin : "");
      const url = new URL(AUTH_PATHS.desktopStart, origin);
      if (surface) url.searchParams.set("surface", surface);
      url.searchParams.set("provider", provider);
      url.searchParams.set("state", state);
      const timezone = deviceTimeZone();
      if (timezone) url.searchParams.set("timezone", timezone);
      return url.toString();
    },
    /** Exchange the deep-link code for a session; the token arrives in `set-auth-token`. */
    async desktopExchange(code: string) {
      const res = await raw(API.desktopExchange.path, { method: "POST", body: JSON.stringify({ code }) });
      if (!res.ok) throw await parseError(res);
      await storeToken(res, true);
      return API.desktopExchange.response.parse(await res.json());
    },

    /**
     * TanStack AI connection adapter for `useChat({ connection, threadId })`. Cookie clients
     * connect directly; bearer clients first fetch a single-use ticket.
     */
    async chatConnection(bot: string) {
      const ticket = options.auth.kind === "bearer" ? (await call("wsTicket", { params: { bot } })).ticket : undefined;
      return webSocket(
        chatSocketUrl(bot, ticket),
        options.WebSocketImpl ? { WebSocketImpl: options.WebSocketImpl } : {},
      );
    },
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
