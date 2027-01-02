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
  // Email / G78, service mark.
  if (app === "resend")
    return "data:image/svg+xml,%3Csvg%20width%3D%2220%22%20height%3D%2220%22%20viewBox%3D%220%200%2020%2020%22%20fill%3D%22none%22%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%3E%0A%3Cpath%20d%3D%22M12.2325%200C16.1058%200%2018.41%202.30417%2018.41%205.36167C18.41%208.41917%2016.1058%2010.7233%2012.2325%2010.7233H10.275L20%2020H13.1292L5.72917%2012.9667C5.19917%2012.4767%204.95417%2011.9058%204.95417%2011.4167C4.95417%2010.7242%205.44333%2010.1125%206.38167%209.8475L10.1933%208.8275C11.6408%208.44%2012.64%207.31917%2012.64%205.85083C12.64%204.05667%2011.1725%203.0175%209.3575%203.0175H0V0H12.2325Z%22%20fill%3D%22black%22%2F%3E%0A%3C%2Fsvg%3E";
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
