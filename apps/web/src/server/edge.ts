/**
 * Worker edge rules applied to every HTTP response (not WebSocket upgrades).
 *
 * - Security headers (D8). The CSP limits framing, `<base>`, plugins and form targets. It does
 *   not limit scripts or `connect-src`: the app loads inline start-up scripts, Generative UI and
 *   WebSockets, and Desktop (`tauri://localhost`) and mobile call the API cross-origin with CORS,
 *   which a CSP on our documents does not affect.
 * - Unknown `/api/*` paths and methods answer JSON 404, never the app shell (D9).
 */

const CSP = ["frame-ancestors 'none'", "base-uri 'self'", "object-src 'none'", "form-action 'self'"].join("; ");

const SECURITY_HEADERS: Record<string, string> = {
  "Content-Security-Policy": CSP,
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  // Microphone: Composer dictation. Nothing else asks for device access.
  "Permissions-Policy": "camera=(), geolocation=(), payment=(), usb=(), microphone=(self)",
};

/** The page of a reset link. The token is after `#`, so it is not in the `Referer`. This is a second barrier. */
const NO_REFERRER_PATH = "/reset-password";

const HSTS = "max-age=31536000; includeSubDomains";

/** Add the security headers. HSTS only over HTTPS (never on http://localhost in development). */
export function withSecurityHeaders(request: Request, response: Response): Response {
  // A WebSocket upgrade (101) must pass through untouched.
  if (response.status === 101 || (response as Response & { webSocket?: unknown }).webSocket) return response;
  const headers = new Headers(response.headers);
  if (new URL(request.url).pathname.startsWith(NO_REFERRER_PATH)) {
    headers.set("Referrer-Policy", "no-referrer");
    headers.set("Cache-Control", "no-store");
  }
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) if (!headers.has(k)) headers.set(k, v);
  if (new URL(request.url).protocol === "https:") headers.set("Strict-Transport-Security", HSTS);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

/** API routes that answer HTML on purpose (shared Report pages). Add new ones here. */
const HTML_API_PREFIXES = ["/api/r/"];

/**
 * The router sends paths it does not know to the app catch-all (HTML). Under `/api/` that is a
 * missing route or method: answer the API error shape instead.
 */
export function apiNotFound(request: Request, response: Response): Response {
  const { pathname } = new URL(request.url);
  if (!pathname.startsWith("/api/") || HTML_API_PREFIXES.some((p) => pathname.startsWith(p))) return response;
  if (!(response.headers.get("content-type") ?? "").includes("text/html")) return response;
  // Preserve a server failure for Issues, but never return a framework error page to an API caller.
  if (response.status >= 500) {
    return Response.json(
      { error: { code: "internal", message: "Something went wrong" } },
      { status: response.status, headers: { "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store" } },
    );
  }
  return Response.json(
    { error: { code: "not_found", message: `No API route for ${request.method} ${pathname}` } },
    { status: 404, headers: { "Access-Control-Allow-Origin": "*" } },
  );
}
