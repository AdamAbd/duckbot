import { ApiClientProvider, PlatformProvider, createApiClient, createBearerAuth } from "@duckbot/data";
import { FeaturesRoot, type FeaturesConfig } from "@duckbot/features";
import { tokens } from "@duckbot/tokens";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { LucideProvider } from "lucide-react-native";
import { useState, type ReactNode } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { Uniwind, useUniwind } from "uniwind";
import {
  API_URL,
  FAKE_OAUTH,
  SOCIAL_PROVIDERS,
  createMobilePlatform,
  createUiStorage,
  mobileFetch,
  signInWithProvider,
} from "./platform";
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

export function AppProviders({ children }: { children: ReactNode }) {
  // `applyTheme`: Uniwind light, dark, or system (follows the phone, re-enables adaptive themes).
  const [platform] = useState(() => ({
    ...createMobilePlatform(),
    applyTheme: (c: "light" | "dark" | "system") => Uniwind.setTheme(c),
  }));
  const [client] = useState(() =>
    createApiClient({ baseUrl: API_URL, auth: createBearerAuth(platform.tokens!), fetch: mobileFetch }),
  );
  const [queryClient] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } } }),
  );
  const [config] = useState<FeaturesConfig>(() => ({
    socialProviders: SOCIAL_PROVIDERS,
    storage: createUiStorage(),
    openWebAccount: () => platform.openExternal(API_URL + "/?settings=account"),
    // Dev: the GitHub button runs the server's fake OAuth provider (round trip without real secrets).
    signInWithProvider: (provider) =>
      signInWithProvider(client, FAKE_OAUTH && provider === "github" ? "fake" : provider),
  }));
  return (
    <SafeAreaProvider>
      <PlatformProvider platform={platform}>
        <ApiClientProvider client={client}>
          <QueryClientProvider client={queryClient}>
            <ThemedIcons>
              <FeaturesRoot config={config}>
                {children}
                <PushBridge />
              </FeaturesRoot>
            </ThemedIcons>
          </QueryClientProvider>
        </ApiClientProvider>
      </PlatformProvider>
    </SafeAreaProvider>
  );
}
