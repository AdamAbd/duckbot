import {
  ApiClientProvider,
  PlatformProvider,
  createApiClient,
  createBrowserPlatform,
  shouldRetryQuery,
  useApiClient,
} from "@duckbot/data";
import { FeaturesRoot, type FeaturesConfig } from "@duckbot/features";
import { TanstackNavigation } from "@duckbot/features/tanstack";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { useMemo, useState, type ReactNode } from "react";

/** Initial social providers from build-time `VITE_DUCKBOT_AUTH_PROVIDERS=google,github`. */
function configuredSocialProviders(): NonNullable<FeaturesConfig["socialProviders"]> {
  const raw = (import.meta.env["VITE_DUCKBOT_AUTH_PROVIDERS"] as string | undefined) ?? "";
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter((s): s is "google" | "github" => s === "google" || s === "github");
}

const initialSocialProviders = configuredSocialProviders();

const webStorage: NonNullable<FeaturesConfig["storage"]> = {
  get: (key) => {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set: (key, value) => {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // Private mode: UI memory only.
    }
  },
};

const openInPlace = (url: string) => window.location.assign(url);
const setTitle = (title: string) => {
  document.title = title;
};

/** Discovers enabled OAuth providers at runtime so Worker secrets work even when build env is empty. */
function WebFeaturesRoot({ children }: { children: ReactNode }) {
  const api = useApiClient();
  const discovery = useQuery({
    queryKey: ["auth-providers"],
    queryFn: () => api.desktopAuthProviders(),
    enabled: typeof window !== "undefined",
    retry: false,
    staleTime: Infinity,
  });
  const socialProviders = discovery.data ?? initialSocialProviders;
  const config = useMemo<FeaturesConfig>(
    () => ({
      socialProviders,
      openInPlace,
      setTitle,
      storage: webStorage,
    }),
    [socialProviders],
  );
  return <FeaturesRoot config={config}>{children}</FeaturesRoot>;
}

/** Web app providers: Query, API client (session cookie), browser Platform, navigation, toasts. */
export function AppProviders({ children }: { children: ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { staleTime: 5_000, refetchOnWindowFocus: false, retry: shouldRetryQuery } },
      }),
  );
  const [api] = useState(() => createApiClient({ baseUrl: "", auth: { kind: "cookie" } }));
  const [platform] = useState(() => createBrowserPlatform());
  return (
    <QueryClientProvider client={queryClient}>
      <ApiClientProvider client={api}>
        <PlatformProvider platform={platform}>
          <TanstackNavigation>
            <WebFeaturesRoot>{children}</WebFeaturesRoot>
          </TanstackNavigation>
        </PlatformProvider>
      </ApiClientProvider>
    </QueryClientProvider>
  );
}
