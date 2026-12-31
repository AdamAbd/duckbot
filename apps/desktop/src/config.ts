/** Production API origin (the `apps/web` Worker). */
export const PRODUCTION_API_URL = "https://duckbot.adamabd.id";
/** Local `vp run dev` (apps/web). */
export const DEV_API_URL = "http://localhost:3000";

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Accept only `https:` origins, or `http:` on loopback (local dev). Returns the origin
 * (no path, no trailing slash) or `null` when the value is not allowed.
 */
export function normalizeApiUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    return null;
  }
  if (url.username || url.password || !/^[a-z0-9:/.[\]-]+$/i.test(url.origin)) return null;
  if (url.protocol === "https:") return url.origin;
  if (url.protocol === "http:" && LOOPBACK.has(url.hostname)) return url.origin;
  return null;
}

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
