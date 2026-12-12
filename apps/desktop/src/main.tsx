import "./styles.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Recovery } from "./recovery";
import { App } from "./app";
import { enabledSocialProviders, resolveApiUrl } from "./config";
import { createMemoryPlatform, createTauriPlatform, isTauri } from "./platform";

async function main() {
  // A plain browser (`vp dev` without Tauri) gets the in-memory platform: nothing persists.
  const platform = isTauri() ? createTauriPlatform() : createMemoryPlatform();
  const info = await platform.appInfo();
  const apiBaseUrl = resolveApiUrl({
    runtime: info.apiBaseUrl,
    build: import.meta.env.VITE_DUCKBOT_API_URL as string | undefined,
    dev: import.meta.env.DEV,
  });
  const socialProviders = enabledSocialProviders(import.meta.env.VITE_DUCKBOT_AUTH_PROVIDERS as string | undefined);
  const root = document.getElementById("root");
  if (!root) throw new Error("#root is missing");
  createRoot(root).render(
    <StrictMode>
      <App platform={platform} apiBaseUrl={apiBaseUrl} socialProviders={socialProviders} />
    </StrictMode>,
  );
}

void main().catch(() => {
  const root = document.getElementById("root");
  if (root) createRoot(root).render(<Recovery state="startup" retry={() => window.location.reload()} />);
});
