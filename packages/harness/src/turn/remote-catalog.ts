import { MODEL_CATALOG, ModelCatalogFile, withRemoteModels, type ModelCatalog } from "@duckbot/domain";
import type { HarnessEnv } from "../env";
import { errorFields, logEvent } from "../observability/log";
import { readBody } from "../proactivity/watch-page";

/** The last valid file, with the address that it came from. */
export const MODEL_CATALOG_KEY = "model-catalog:v1";
/** Exists while no new check is necessary. Its value is the address of the check. */
export const MODEL_CATALOG_CHECK_KEY = "model-catalog:v1:checked";
const CHECK_SECONDS = 15 * 60;
const TIMEOUT_MS = 5_000;
const MAX_BYTES = 256 * 1024;

type CatalogEnv = Pick<HarnessEnv, "KV" | "MODEL_CATALOG_URL" | "ALLOW_INSECURE_LOCALHOST" | "ENVIRONMENT">;

/** HTTPS, or `http://localhost` in development, as for MCP servers and Infisical. */
function assertCatalogUrl(address: string, env: CatalogEnv): void {
  const url = new URL(address);
  if (url.username || url.password) throw new Error("The Model catalog address must not contain a password");
  if (url.protocol === "https:") return;
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  const insecure = env.ALLOW_INSECURE_LOCALHOST === "on" && env.ENVIRONMENT !== "production";
  if (url.protocol === "http:" && local && insecure) return;
  throw new Error("The Model catalog must use HTTPS");
}

/** Read the remote file and save it. The request has no key, no cookie, and no User data. */
async function refreshCatalog(env: CatalogEnv, url: string, saved: string | null): Promise<void> {
  try {
    // First, so that a source that fails gets about one request in 15 minutes, not one for each Run.
    await env.KV.put(MODEL_CATALOG_CHECK_KEY, url, { expirationTtl: CHECK_SECONDS });
    assertCatalogUrl(url, env);
    const res = await fetch(url, {
      headers: { accept: "application/json" },
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.status !== 200) {
      await res.body?.cancel();
      return logEvent("warn", "model_catalog.refresh_failed", { httpStatus: res.status });
    }
    const body = new TextDecoder().decode(await readBody(res, MAX_BYTES));
    const file = ModelCatalogFile.parse(JSON.parse(body));
    const next = JSON.stringify({ url, file });
    if (next !== saved) await env.KV.put(MODEL_CATALOG_KEY, next);
  } catch (error) {
    logEvent("warn", "model_catalog.refresh_failed", errorFields(error));
  }
}

function parseSaved(saved: string | null, url: string): ModelCatalog {
  if (!saved) return MODEL_CATALOG;
  const value = JSON.parse(saved) as { url?: unknown; file?: unknown };
  // A file from an earlier address has no effect.
  return value.url === url ? withRemoteModels(ModelCatalogFile.parse(value.file)) : MODEL_CATALOG;
}

/**
 * The Model catalog for one request: the last valid remote file in KV, then the snapshot. Clients
 * and Runs use this one function. It never waits for the remote file: `waitUntil` gets the new
 * check, and the next request uses its result. It never throws.
 */
export async function readModelCatalog(
  env: CatalogEnv,
  waitUntil: (refresh: Promise<void>) => void,
): Promise<ModelCatalog> {
  const url = env.MODEL_CATALOG_URL?.trim();
  if (!url) return MODEL_CATALOG;
  try {
    const [saved, checked] = await Promise.all([env.KV.get(MODEL_CATALOG_KEY), env.KV.get(MODEL_CATALOG_CHECK_KEY)]);
    if (checked !== url) waitUntil(refreshCatalog(env, url, saved));
    return parseSaved(saved, url);
  } catch (error) {
    logEvent("warn", "model_catalog.read_failed", errorFields(error));
    return MODEL_CATALOG;
  }
}
