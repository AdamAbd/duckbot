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

const invalid = "This address is not a Duck Bot server";
export function serverProblem(reason: unknown) {
  if (reason === "invalid") return invalid;
  if (reason === "old") return "Update your server first";
  if (reason === "app") return "Update Duck Bot first";
  return "No answer";
}

export function serverAddress(value: string) {
  if (!/^https?:\/\/[^/?#@\\\s]+\/?$/i.test(value.trim())) return null;
  return normalizeApiUrl(value);
}

function version(value: unknown) {
  if (typeof value !== "string" || !/^\d+\.\d+\.\d+$/.test(value)) return null;
  const parts = value.split(".").map(Number);
  return parts.every(Number.isSafeInteger) ? parts : null;
}

// Keep this contract in step with the native Desktop probe in server.rs.
function compatible(body: Record<string, unknown>, appVersion: string) {
  if (body.ok === true && body.version === "0.0.0" && Object.keys(body).length === 2)
    return { error: serverProblem("old") };
  if (body.ok !== true || body.server !== "Duck Bot") return { error: invalid };
  const minimum = version(body.minAppVersion);
  const app = version(appVersion);
  if (!minimum) return { error: serverProblem("old") };
  const difference = minimum.findIndex((n, i) => n !== app?.[i]);
  if (!app || (difference >= 0 && minimum[difference]! > app[difference]!)) return { error: serverProblem("app") };
  if (body.migrations === "missing" || typeof body.version !== "string" || !body.version)
    return { error: serverProblem("old") };
  if (body.bindings !== "ready" || body.migrations !== "current") return { error: serverProblem("offline") };
  return { version: body.version };
}

export async function checkServer(
  origin: string,
  appVersion: string,
  probe: (url: string, init: RequestInit) => Promise<Pick<Response, "ok" | "body">>,
  signal: AbortSignal,
): Promise<{ version: string; error?: never } | { error: string; version?: never }> {
  if (serverAddress(origin) !== origin) return { error: invalid };
  try {
    const response = await probe(origin + "/api/health", { credentials: "omit", redirect: "manual", signal });
    const reader = response.body?.getReader();
    if (!reader || !response.ok) {
      await reader?.cancel();
      return { error: invalid };
    }
    const bytes = new Uint8Array(16384);
    let size = 0;
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      if (size + chunk.value.length > bytes.length) {
        await reader.cancel();
        return { error: invalid };
      }
      bytes.set(chunk.value, size);
      size += chunk.value.length;
    }
    try {
      return compatible(JSON.parse(new TextDecoder().decode(bytes.subarray(0, size))), appVersion);
    } catch {
      return { error: invalid };
    }
  } catch {
    return { error: serverProblem("offline") };
  }
}
