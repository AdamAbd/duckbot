import {
  ApiClientProvider,
  PlatformProvider,
  createApiClient,
  createBearerAuth,
  createQueryClient,
  shouldRetryQuery,
  useApiClient,
} from "@duckbot/data";
import { MobileServer, FeaturesRoot, type FeaturesConfig } from "@duckbot/features";
import { tokens } from "@duckbot/tokens";
import { focusManager, QueryClientProvider, useQuery, useQueryClient } from "@tanstack/react-query";
import { LucideProvider } from "lucide-react-native";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { AppState, Platform } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { Uniwind, useUniwind } from "uniwind";
import {
  API_URL,
  FAKE_OAUTH,
  SOCIAL_PROVIDERS,
  createMobilePlatform,
  createUiStorage,
  mobileFetch,
  probeServer,
  resolveSocialProviders,
  signInWithProvider,
} from "./platform";
import { watchNetwork } from "./platform/network";
import { router } from "expo-router";
import { loadServer, type ServerSession } from "./platform/server-session";
import { createVoiceDrafts } from "./platform/voice-drafts";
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

interface ServerProps {
  server: ServerSession;
  onChange: (server: ServerSession) => void;
  children: ReactNode;
}
function MobileFeaturesRoot({
  platform,
  server,
  onChange,
  children,
}: ServerProps & {
  platform: ReturnType<typeof createMobilePlatform>;
}) {
  const qc = useQueryClient();
  const { origin, scope } = server;
  const fake = FAKE_OAUTH && origin === API_URL;
  const client = useApiClient();
  const discovery = useQuery({
    queryKey: ["auth-providers", origin],
    queryFn: () => client.desktopAuthProviders(),
    retry: shouldRetryQuery,
    staleTime: 5 * 60_000,
  });
  const socialProviders = useMemo(
    () => resolveSocialProviders(Platform.OS === "android" ? [] : SOCIAL_PROVIDERS, discovery.data, fake),
    [discovery.data, fake],
  );
  const [storage] = useState(() => ({ ...createUiStorage(scope), recordings: createVoiceDrafts(scope) }));
  const config = useMemo<FeaturesConfig>(
    () => ({
      authServer: (disabled) =>
        Platform.OS === "android" && (
          <MobileServer
            disabled={disabled}
            current={origin}
            defaultServer={API_URL}
            probe={probeServer}
            select={async (address) => {
              const next = await server.change(address, async () => platform.phonePush?.(client, "sign-out"));
              qc.clear();
              router.replace("/sign-in");
              onChange(next);
            }}
          />
        ),
      socialProviders,
      storage,
      openWebAccount: (page) =>
        platform.openExternal(`${origin}/?settings=account&${page === "download" ? "data=download" : "show=sign-in"}`),
      // Dev: the GitHub button runs the server's fake OAuth provider (round trip without real secrets).
      signInWithProvider: (provider) =>
        signInWithProvider(client, fake && provider === "github" ? "fake" : provider, server.active),
    }),
    [socialProviders, storage, platform, client, server, origin, onChange, qc, fake],
  );
  return (
    <FeaturesRoot config={config}>
      {children}
      {platform.phonePush && <PushBridge since={server.since} active={server.active} />}
    </FeaturesRoot>
  );
}

export function AppProviders({ children }: { children: ReactNode }) {
  const [server, setServer] = useState(loadServer);
  return (
    <ServerProviders key={server.scope} server={server} onChange={setServer}>
      {children}
    </ServerProviders>
  );
}

function ServerProviders({ server, onChange, children }: ServerProps) {
  // `applyTheme`: Uniwind light, dark, or system (follows the phone, re-enables adaptive themes).
  const [platform] = useState(() => ({
    ...createMobilePlatform(server),
    applyTheme: (c: "light" | "dark" | "system") => Uniwind.setTheme(c),
  }));
  const [client] = useState(() =>
    createApiClient({
      baseUrl: server.origin,
      auth: createBearerAuth(server.tokens),
      fetch: async (url, init) => {
        if (!server.active()) throw new Error("Server changed");
        const response = await mobileFetch(url, init);
        if (!server.active()) throw new Error("Server changed");
        return response;
      },
      XMLHttpRequestImpl: XMLHttpRequest,
    }),
  );
  const [queryClient] = useState(() => createQueryClient("mobile"));
  useEffect(watchNetwork, []);
  // React Native has no `visibilitychange`: an app in the background reads no messages and does not poll.
  useEffect(() => {
    if (AppState.currentState) focusManager.setFocused(AppState.currentState === "active");
    const listener = AppState.addEventListener("change", (state) => focusManager.setFocused(state === "active"));
    return () => listener.remove();
  }, []);
  return (
    <SafeAreaProvider>
      <PlatformProvider platform={platform}>
        <ApiClientProvider client={client}>
          <QueryClientProvider client={queryClient}>
            <ThemedIcons>
              <MobileFeaturesRoot platform={platform} server={server} onChange={onChange}>
                {children}
              </MobileFeaturesRoot>
            </ThemedIcons>
          </QueryClientProvider>
        </ApiClientProvider>
      </PlatformProvider>
    </SafeAreaProvider>
  );
}
