import { queryOptions } from "@tanstack/react-query";
import type { ModelRef, SkillReview } from "@duckbot/domain";
import type { ApiClient } from "./client";
import type { LaunchAtLogin } from "./platform";
import { queryKeys } from "./query-keys";

export const SETTINGS_MS = 5 * 60_000;
const settings = { staleTime: SETTINGS_MS, meta: { refreshOnReturn: true } };
const catalog = { ...settings, staleTime: 10 * 60_000, gcTime: 10 * 60_000 };

export function secretsOptions(api: ApiClient) {
  return queryOptions({ ...settings, queryKey: queryKeys.secrets, queryFn: () => api.listSecrets() });
}

export function modelSlotsOptions(api: ApiClient) {
  return queryOptions({ ...settings, queryKey: queryKeys.modelSlots, queryFn: () => api.getModelSlots() });
}

export function modelCatalogOptions(api: ApiClient) {
  return queryOptions({ ...catalog, queryKey: queryKeys.modelCatalog, queryFn: () => api.getModelCatalog() });
}

export function modelFavoritesOptions(api: ApiClient) {
  return queryOptions({ ...settings, queryKey: queryKeys.modelFavorites, queryFn: () => api.getModelFavorites() });
}

export function dataDownloadOptions(api: ApiClient) {
  return queryOptions({
    // Download and deletion dialogs wait for an answer after each open.
    staleTime: 0,
    refetchOnWindowFocus: true,
    queryKey: queryKeys.dataDownload,
    queryFn: () => api.getDataDownload(),
  });
}

export function accountDeletionOptions(api: ApiClient) {
  return queryOptions({ staleTime: 0, queryKey: queryKeys.accountDeletion, queryFn: () => api.getAccountDeletion() });
}

export function accountPictureOptions(api: ApiClient, id: string) {
  return queryOptions({
    staleTime: Infinity,
    queryKey: queryKeys.accountPicture(id),
    queryFn: () => api.accountPicture(id),
  });
}

export function passwordResetOptions(api: ApiClient) {
  return queryOptions({
    staleTime: Infinity,
    queryKey: queryKeys.passwordReset,
    queryFn: () => api.getPasswordReset(),
  });
}

export function botSettingsOptions(api: ApiClient, bot: string) {
  return queryOptions({ ...settings, queryKey: queryKeys.botSettings(bot), queryFn: () => api.getBotSettings(bot) });
}

export function usageOptions(api: ApiClient, days: number) {
  return queryOptions({ ...settings, queryKey: queryKeys.usage(days), queryFn: () => api.getUsage(days) });
}

export function onboardingOptions(api: ApiClient) {
  return queryOptions({ queryKey: queryKeys.onboarding, queryFn: () => api.getOnboarding() });
}

export function vaultStatusOptions(api: ApiClient) {
  return queryOptions({ ...settings, queryKey: queryKeys.vaultStatus, queryFn: () => api.getVaultStatus() });
}

export function voicesOptions(api: ApiClient, model: ModelRef | null) {
  return queryOptions({
    ...catalog,
    queryKey: queryKeys.voices(model?.vendor, model?.model),
    queryFn: () => api.listSpeechVoices(model!),
  });
}

export function pictureCatalogOptions(api: ApiClient, model: ModelRef | null) {
  return queryOptions({
    ...catalog,
    queryKey: queryKeys.pictureOptions(model?.vendor, model?.model),
    queryFn: () => api.listPictureOptions(model!),
  });
}

export function vendorsOptions(api: ApiClient) {
  return queryOptions({ ...settings, queryKey: queryKeys.vendors, queryFn: () => api.listVendors() });
}

export function appsOptions(api: ApiClient) {
  return queryOptions({ ...catalog, queryKey: queryKeys.apps, queryFn: () => api.listApps() });
}

export function appOptions(api: ApiClient, toolkit: string) {
  return queryOptions({ ...settings, queryKey: queryKeys.app(toolkit), queryFn: () => api.getApp(toolkit) });
}

export function appsWebhookOptions(api: ApiClient) {
  return queryOptions({ ...settings, queryKey: queryKeys.appsWebhook, queryFn: () => api.getAppsWebhook() });
}

export function mcpOptions(api: ApiClient) {
  return queryOptions({ ...settings, queryKey: queryKeys.mcp, queryFn: () => api.listMcpServers() });
}

export function mcpSignInOptions(api: ApiClient, id: string | null) {
  return queryOptions({ staleTime: 0, queryKey: queryKeys.mcpSignIn(id), queryFn: () => api.getMcpSignIn(id!) });
}

export function skillsOptions(api: ApiClient) {
  return queryOptions({ ...catalog, queryKey: queryKeys.skills, queryFn: () => api.listSkills() });
}

export function skillChecksOptions(api: ApiClient) {
  return queryOptions({ staleTime: 30 * 60_000, queryKey: queryKeys.skillChecks, queryFn: () => api.checkSkills() });
}

export function skillFileOptions(api: ApiClient, slug: string, installedAt: string, path: string) {
  return queryOptions({
    staleTime: Infinity,
    queryKey: queryKeys.skillFile(slug, installedAt, path),
    queryFn: () => api.readSkillFile(slug, path),
  });
}

export function agentsOptions(api: ApiClient) {
  return queryOptions({ ...settings, queryKey: queryKeys.agents, queryFn: () => api.listAgents() });
}

export function devicesOptions(api: ApiClient) {
  return queryOptions({ ...settings, queryKey: queryKeys.devices, queryFn: () => api.listDevices() });
}

export function consentOptions(api: ApiClient, query: { client_id: string; scope?: string } | null) {
  return queryOptions({
    staleTime: 0,
    queryKey: queryKeys.consent(query?.client_id ?? "", query?.scope ?? ""),
    queryFn: () => api.consentInfo(query!),
  });
}

export function emailSettingsOptions(api: ApiClient) {
  return queryOptions({ ...settings, queryKey: queryKeys.emailSettings, queryFn: () => api.getEmailSettings() });
}

export function telegramSettingsOptions(api: ApiClient) {
  return queryOptions({ ...settings, queryKey: queryKeys.telegramSettings, queryFn: () => api.getTelegramSettings() });
}

export function notificationSettingsOptions(api: ApiClient) {
  return queryOptions({
    ...settings,
    queryKey: queryKeys.notificationSettings,
    queryFn: () => api.getNotificationSettings(),
  });
}

export function notificationDevicesOptions(api: ApiClient) {
  return queryOptions({
    ...settings,
    queryKey: queryKeys.notificationDevices,
    queryFn: () => api.listNotificationDevices(),
  });
}

export function computersOptions(api: ApiClient) {
  return queryOptions({ ...settings, queryKey: queryKeys.computers, queryFn: () => api.getComputers(true) });
}

export function botShareOptions(api: ApiClient, bot: string, id: string) {
  return queryOptions({ staleTime: 0, queryKey: queryKeys.botShare(id), queryFn: () => api.getShare(bot) });
}

export function sharedBotOptions(api: ApiClient, id: string) {
  return queryOptions({ staleTime: 0, queryKey: queryKeys.sharedBot(id), queryFn: () => api.readShare(id) });
}

// Admin must check the latest review and permissions on each visit.
const admin = { staleTime: 0, gcTime: 0 };

export function adminAnalyticsOptions(api: ApiClient, period: 7 | 30 | 90) {
  return queryOptions({
    ...admin,
    queryKey: queryKeys.adminAnalytics(period),
    queryFn: () => api.call("adminAnalytics", { params: { period: String(period) } }),
  });
}

export function skillCatalogOptions(api: ApiClient) {
  return queryOptions({ ...catalog, queryKey: queryKeys.skillCatalog, queryFn: () => api.call("skillCatalog") });
}

export function adminBotsOptions(api: ApiClient) {
  return queryOptions({ ...admin, queryKey: queryKeys.adminBots, queryFn: () => api.call("adminBots") });
}

export function adminSkillsOptions(api: ApiClient) {
  return queryOptions({ ...admin, queryKey: queryKeys.adminSkills, queryFn: () => api.call("adminSkills") });
}

export function skillComparisonOptions(api: ApiClient, compare: string | undefined, target?: string) {
  return queryOptions({
    staleTime: 0,
    queryKey: queryKeys.skillComparison(compare, target),
    queryFn: () => api.call("compareSkill", { query: { compare, target } }),
  });
}

export function readyBotsOptions(api: ApiClient) {
  return queryOptions({ ...catalog, queryKey: queryKeys.readyBots, queryFn: () => api.readyBots() });
}

export function authProvidersOptions(api: ApiClient, origin?: string) {
  return queryOptions({
    queryKey: queryKeys.authProviders(origin),
    queryFn: () => api.desktopAuthProviders(),
    staleTime: settings.staleTime,
  });
}

export function signInMethodsOptions(api: ApiClient, userId?: string) {
  return queryOptions({
    ...settings,
    queryKey: queryKeys.signInMethods(userId),
    queryFn: () => api.listAccounts(),
    enabled: userId !== undefined,
    refetchOnWindowFocus: "always",
  });
}

export function signInIdentityOptions(api: ApiClient, id: string, provider: "google" | "github") {
  return queryOptions({
    ...settings,
    queryKey: queryKeys.signInIdentity(provider, id),
    queryFn: () => api.accountLabel(id, provider),
    retry: false,
  });
}

export function launchAtLoginOptions(launch: LaunchAtLogin) {
  return queryOptions({
    queryKey: queryKeys.launchAtLogin,
    queryFn: () => launch.status(),
    staleTime: settings.staleTime,
    networkMode: "always",
  });
}

export function desktopPairingOptions(api: ApiClient, id?: string | null) {
  return queryOptions({
    queryKey: queryKeys.desktopPairing(id),
    queryFn: () => api.listDesktops(),
    enabled: Boolean(id),
    retry: false,
    staleTime: 0,
  });
}

export function skillReviewOptions(slug: string) {
  return queryOptions({
    queryKey: queryKeys.skillReview(slug),
    queryFn: ({ client }) => client.getQueryData<SkillReview>(queryKeys.skillReview(slug)) ?? null,
    staleTime: Infinity,
    gcTime: 60 * 60_000,
  });
}

export function codingRunListOptions(api: ApiClient, bot: string, computerId?: string) {
  return queryOptions({
    queryKey: computerId ? queryKeys.codingRecent(bot, computerId) : queryKeys.codingActive(bot),
    // Computer removal needs a fresh list, including Runs waiting for Approval.
    staleTime: 0,
    queryFn: async () =>
      (await (computerId ? api.listCodingRuns(bot, 1, computerId) : api.listCodingRuns(bot, "active"))).runs,
  });
}
export function codingRunsOptions(api: ApiClient, bot: string) {
  return queryOptions({
    queryKey: queryKeys.codingRuns(bot),
    queryFn: async () => (await api.listCodingRuns(bot)).runs,
  });
}
export function codingRunOptions(api: ApiClient, bot: string, id: string | null) {
  return queryOptions({ queryKey: queryKeys.codingRun(bot, id ?? ""), queryFn: () => api.getCodingRun(bot, id!) });
}
export function copyUpdateOptions(api: ApiClient, bot: string, id: string) {
  return queryOptions({
    queryKey: queryKeys.copyUpdate(id),
    queryFn: () => api.copyUpdate(bot, { action: "preview" }),
    staleTime: 0,
    gcTime: 0,
  });
}
export function usageRingOptions(api: ApiClient) {
  return queryOptions({ queryKey: queryKeys.usageRing, queryFn: () => api.getUsage(1, true) });
}

/** The switch belongs to this installation. Only its state enters the cache. */
export function thisDeviceOptions<T extends string>(read: () => Promise<T>) {
  return queryOptions({
    queryKey: queryKeys.thisDevice,
    queryFn: read,
    staleTime: SETTINGS_MS,
    networkMode: "always",
    retry: false,
  });
}
