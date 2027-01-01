import { useEffect, useState } from "react";
import { apps, chunkSize, loads } from "../assets/apps.gen";
import { LOGO_SRC } from "../assets/logos.gen";
import type { AppLogoName } from "./types";

const byToolkit = new Map<string, AppLogoName>();
const byLogo = new Map<string, { name: string; chunk: number }>();
for (const [index, [toolkit, name, logo]] of apps.entries()) {
  byToolkit.set(toolkit, logo);
  byLogo.set(logo, { name, chunk: Math.floor(index / chunkSize) });
}

export function appLogo(toolkit: string) {
  return byToolkit.get(toolkit) ?? null;
}

export function logoLetter(app: AppLogoName) {
  return (byLogo.get(app)?.name ?? app).charAt(0).toUpperCase();
}

export function figmaLogo(app: AppLogoName) {
  return Object.hasOwn(LOGO_SRC, app) ? LOGO_SRC[app as keyof typeof LOGO_SRC] : undefined;
}

export async function loadLogo(app: AppLogoName) {
  const entry = byLogo.get(app);
  if (!entry) return undefined;
  const chunk = await loads[entry.chunk]?.();
  return chunk?.images[app];
}

export function useLogo(app: AppLogoName) {
  const [loaded, setLoaded] = useState<{ app: AppLogoName; src?: string }>();
  const svg = figmaLogo(app);
  useEffect(() => {
    if (svg) return;
    let current = true;
    void loadLogo(app)
      .then((src) => {
        if (current && src) setLoaded({ app, src });
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [app, svg]);
  return {
    /** A dark mark needs white behind it in dark mode. Colored Figma logos do not. */
    tile: app.startsWith("app-") || ["linear", "notion", "sentry"].includes(app),
    src: loaded?.app === app ? loaded.src : svg,
    failed: () => setLoaded({ app }),
  };
}
