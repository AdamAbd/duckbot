import { promises as dns } from "node:dns";
import { publicHttpsAddress } from "@duckbot/domain";

/**
 * Watch-before-wake request. A Bot chose the address, so the server treats it as hostile:
 *
 * - The first address and each redirect must pass `publicHttpsAddress` (text) and the DNS check.
 * - One time limit covers DNS, all redirects, and the body. The body has a size limit.
 *
 * DNS on Workers: `node:dns` has `resolve4` and `resolve6` (DNS over HTTPS to 1.1.1.1), but no
 * `lookup`. `fetch` resolves the name again, and a Worker cannot select the IP address of a request.
 * A host that changes its DNS answer between the two steps can thus pass the check (DNS rebinding).
 */

export const WATCH_LIMITS = { timeoutMs: 10_000, maxBytes: 2_000_000, maxRedirects: 5 } as const;

export type ResolveHost = (host: string) => Promise<string[]>;

/** True for a public unicast address (IANA special-purpose registries). Unknown text is not public. */
export function isPublicIp(ip: string): boolean {
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (v4) {
    const [a, b, c] = v4.slice(1).map(Number) as [number, number, number, number];
    if (v4.slice(1).some((n) => Number(n) > 255)) return false;
    return !(
      a === 0 ||
      a === 10 ||
      a === 127 ||
      a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 0 && (c === 0 || c === 2)) ||
      (a === 192 && b === 88 && c === 99) ||
      (a === 192 && b === 168) ||
      (a === 198 && (b === 18 || b === 19)) ||
      (a === 198 && b === 51 && c === 100) ||
      (a === 203 && b === 0 && c === 113)
    );
  }
  // Only 2000::/3 is public. This excludes ::1, ::ffff:0:0/96, 64:ff9b::/96, fc00::/7, fe80::/10, ff00::/8.
  const v6 = /^([23][0-9a-f]{3}):([0-9a-f]{0,4}):[0-9a-f:.]*$/i.exec(ip);
  if (!v6) return false;
  const first = parseInt(v6[1]!, 16);
  const second = parseInt(v6[2]! || "0", 16);
  return !(
    (first === 0x2001 && (second < 0x200 || second === 0xdb8)) || // Teredo, ORCHID, documentation
    first === 0x2002 || // 6to4: holds an IPv4 address
    (first === 0x3fff && second < 0x1000) // documentation
  );
}

/** All A and AAAA records. Only "no such record" counts as empty: another DNS error stops the check. */
export const resolveWithDns: ResolveHost = async (host) => {
  const records = (query: Promise<string[]>) =>
    query.catch((error: unknown) => {
      const code = String((error as { code?: unknown } | null)?.code);
      if (/^(ENOTFOUND|ENODATA)$/.test(code)) return [];
      throw error;
    });
  return (await Promise.all([records(dns.resolve4(host)), records(dns.resolve6(host))])).flat();
};

export interface AddressCheck {
  resolveHost?: ResolveHost;
  /** For local development and tests: also permit `http://localhost`. */
  allowInsecureLocalhost?: boolean;
}

/** True for a public HTTPS address: its text, and each address in its DNS answer. Follow no redirect without it. */
export async function isPublicAddress(address: string, options: AddressCheck = {}): Promise<boolean> {
  if (options.allowInsecureLocalhost && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(address)) return true;
  const url = publicHttpsAddress(address);
  if (!url) return false;
  return resolvesPublic(url, options.resolveHost);
}

async function resolvesPublic(url: string, resolveHost: ResolveHost = resolveWithDns): Promise<boolean> {
  const ips = await resolveHost(new URL(url).hostname);
  return ips.length > 0 && ips.every(isPublicIp);
}

/** Read the page, or throw. The caller then wakes the Model, because it cannot tell if the page changed. */
export async function readWatchPage(
  address: string,
  deps: { fetch?: typeof fetch; resolveHost?: ResolveHost; timeoutMs?: number; maxBytes?: number } = {},
): Promise<Uint8Array> {
  const send = deps.fetch ?? fetch;
  const maxBytes = deps.maxBytes ?? WATCH_LIMITS.maxBytes;
  const abort = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const error = new Error("Watch address: time limit");
      reject(error);
      abort.abort(error);
    }, deps.timeoutMs ?? WATCH_LIMITS.timeoutMs);
  });

  const read = async (): Promise<Uint8Array> => {
    let next = address;
    for (let hop = 0; hop <= WATCH_LIMITS.maxRedirects; hop += 1) {
      const url = publicHttpsAddress(next);
      if (!url) throw new Error("Watch address: not a public HTTPS address");
      if (!(await resolvesPublic(url, deps.resolveHost))) throw new Error("Watch address: not a public host");
      abort.signal.throwIfAborted();
      const res = await send(url, { redirect: "manual", signal: abort.signal });
      const location = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
      if (!location) return readBody(res, maxBytes);
      await res.body?.cancel();
      next = new URL(location, url).href;
    }
    throw new Error("Watch address: too many redirects");
  };
  try {
    return await Promise.race([read(), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export async function readBody(res: Response, maxBytes: number): Promise<Uint8Array> {
  const reader = res.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw new Error("The answer is over the size limit");
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.byteLength;
  }
  return out;
}
