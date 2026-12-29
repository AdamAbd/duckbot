import {
  ApiClientProvider,
  PlatformProvider,
  createApiClient,
  createBearerAuth,
  shouldRetryQuery,
  useApiClient,
} from "@duckbot/data";
import { FeaturesRoot, type FeaturesConfig } from "@duckbot/features";
import { tokens } from "@duckbot/tokens";
import { focusManager, QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { LucideProvider } from "lucide-react-native";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { AppState } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { Uniwind, useUniwind } from "uniwind";
import {
  API_URL,
  FAKE_OAUTH,
  SOCIAL_PROVIDERS,
  createMobilePlatform,
  createUiStorage,
  mobileFetch,
  resolveSocialProviders,
  signInWithProvider,
} from "./platform";
import { voiceDrafts } from "./platform/voice-drafts";
import { PushBridge } from "./platform/push-bridge";

// M8 Theme: follow the phone until the User's stored choice loads (FeaturesRoot ThemeSync).
Uniwind.setTheme("system");

/** Icons follow the painted theme (tokens only, no new colours). */
function ThemedIcons({ children }: { children: ReactNode }) {
  const { theme } = useUniwind();
  const color = theme === "dark" ? tokens.color.dark.foreground : tokens.color.light.foreground;
  return (
    <LucideProvider size={16} color={color} strokeWidth={2}>
      {children}
    </LucideProvider>
  );
}

/** Discovers enabled OAuth providers at runtime when `EXPO_PUBLIC_AUTH_PROVIDERS` is empty. */
function MobileFeaturesRoot({
  platform,
  children,
}: {
  platform: ReturnType<typeof createMobilePlatform>;
  children: ReactNode;
}) {
  const client = useApiClient();
  const discovery = useQuery({
    queryKey: ["auth-providers", API_URL],
    queryFn: () => client.desktopAuthProviders(),
    enabled: SOCIAL_PROVIDERS.length === 0,
    retry: shouldRetryQuery,
    staleTime: 5 * 60_000,
  });
  const socialProviders = useMemo(
    () => resolveSocialProviders(SOCIAL_PROVIDERS, discovery.data, FAKE_OAUTH),
    [discovery.data],
  );
  const [storage] = useState(() => ({ ...createUiStorage(), recordings: voiceDrafts }));
  const config = useMemo<FeaturesConfig>(
    () => ({
      socialProviders,
      storage,
      openWebAccount: (page) =>
        platform.openExternal(`${API_URL}/?settings=account&${page === "download" ? "data=download" : "show=sign-in"}`),
      // Dev: the GitHub button runs the server's fake OAuth provider (round trip without real secrets).
      signInWithProvider: (provider) =>
        signInWithProvider(client, FAKE_OAUTH && provider === "github" ? "fake" : provider),
    }),
    [socialProviders, storage, platform, client],
  );
  return (
    <FeaturesRoot config={config}>
      {children}
      <PushBridge />
    </FeaturesRoot>
  );
}

export function AppProviders({ children }: { children: ReactNode }) {
  // `applyTheme`: Uniwind light, dark, or system (follows the phone, re-enables adaptive themes).
  const [platform] = useState(() => ({
    ...createMobilePlatform(),
    applyTheme: (c: "light" | "dark" | "system") => Uniwind.setTheme(c),
  }));
  const [client] = useState(() =>
    createApiClient({
      baseUrl: API_URL,
      auth: createBearerAuth(platform.tokens!),
      fetch: mobileFetch,
      XMLHttpRequestImpl: XMLHttpRequest,
    }),
  );
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            retry: (failureCount, error) => shouldRetryQuery(failureCount, error) && failureCount < 1,
            refetchOnWindowFocus: false,
          },
        },
      }),
  );
  // React Native has no `visibilitychange`: an app in the background reads no messages and does not poll.
  useEffect(() => {
    const listener = AppState.addEventListener("change", (state) => focusManager.setFocused(state === "active"));
    return () => listener.remove();
  }, []);
  return (
    <SafeAreaProvider>
      <PlatformProvider platform={platform}>
        <ApiClientProvider client={client}>
          <QueryClientProvider client={queryClient}>
            <ThemedIcons>
              <MobileFeaturesRoot platform={platform}>{children}</MobileFeaturesRoot>
            </ThemedIcons>
          </QueryClientProvider>
        </ApiClientProvider>
      </PlatformProvider>
    </SafeAreaProvider>
  );
}
