import { ApiClientProvider, PlatformProvider, createApiClient, createBrowserPlatform } from "@duckbot/data";
import { FeaturesRoot, type FeaturesConfig } from "@duckbot/features";
import { TanstackNavigation } from "@duckbot/features/tanstack";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";

/** Social providers the server enables, from `VITE_DUCKBOT_AUTH_PROVIDERS=google,github`. */
function socialProviders(): FeaturesConfig["socialProviders"] {
  const raw = (import.meta.env["VITE_DUCKBOT_AUTH_PROVIDERS"] as string | undefined) ?? "";
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter((s): s is "google" | "github" => s === "google" || s === "github");
}

const webConfig: FeaturesConfig = {
  socialProviders: socialProviders(),
  openInPlace: (url) => window.location.assign(url),
  setTitle: (title) => {
    document.title = title;
  },
  storage: {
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
  },
};

/** Web app providers: Query, API client (session cookie), browser Platform, navigation, toasts. */
export function AppProviders({ children }: { children: ReactNode }) {
  const [queryClient] = useState(
    () => new QueryClient({ defaultOptions: { queries: { staleTime: 5_000, refetchOnWindowFocus: false } } }),
  );
  const [api] = useState(() => createApiClient({ baseUrl: "", auth: { kind: "cookie" } }));
  const [platform] = useState(() => createBrowserPlatform());
  return (
    <QueryClientProvider client={queryClient}>
      <ApiClientProvider client={api}>
        <PlatformProvider platform={platform}>
          <TanstackNavigation>
            <FeaturesRoot config={webConfig}>{children}</FeaturesRoot>
          </TanstackNavigation>
        </PlatformProvider>
      </ApiClientProvider>
    </QueryClientProvider>
  );
}
