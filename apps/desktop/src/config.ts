import { normalizeApiUrl } from "@duckbot/data";
export { normalizeApiUrl };
/** Production API origin (the `apps/web` Worker). */
export const PRODUCTION_API_URL = "https://duckbot.adamabd.id";
/** Local `vp run dev` (apps/web). */
export const DEV_API_URL = "http://localhost:3000";

/**
 * API origin, first valid of: runtime override (Desktop `DUCKBOT_API_URL`), build value
 * (`VITE_DUCKBOT_API_URL`), then the mode default.
 */
export function resolveApiUrl(input: { runtime?: string | null; build?: string | null; dev: boolean }): string {
  return (
    normalizeApiUrl(input.runtime) ?? normalizeApiUrl(input.build) ?? (input.dev ? DEV_API_URL : PRODUCTION_API_URL)
  );
}

/** Social providers enabled in this build (`VITE_DUCKBOT_AUTH_PROVIDERS=google,github`). Mirrors the server env gate. */
export function enabledSocialProviders(value: string | undefined): Array<"google" | "github"> {
  return (value ?? "")
    .split(",")
    .map((p) => p.trim())
    .filter((p): p is "google" | "github" => p === "google" || p === "github");
}
