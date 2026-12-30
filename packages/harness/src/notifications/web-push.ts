import type { PushPayload } from "@duckbot/domain";

/**
 * Web Push from a Worker with WebCrypto only: VAPID (RFC 8292, ES256 JWT) and `aes128gcm`
 * payload encryption (RFC 8291). Payloads hold fixed sentences and ids only (never chat text,
 * Memory, or Secret values); the push service sees ciphertext.
 */

export interface VapidKeys {
  /** base64url of the 65-byte uncompressed P-256 public key (also given to the browser). */
  publicKey: string;
  /** base64url of the 32-byte private scalar `d`. */
  privateKey: string;
  /** `mailto:` or `https:` contact for push services. */
  subject: string;
}

/**
 * Development-only VAPID pair (like `DEV_VAULT_MASTER_KEY`). Production must set the secrets
 * `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and the text `VAPID_SUBJECT`.
 */
export const DEV_VAPID_KEYS: VapidKeys = {
  publicKey: "BNIAcCKwLG-b8kf4VNKbhDrXSM_TuXeITr5qqp0ufIFk9YBmf7BDtlPnmSVVRg3COGs7PEdzgdhEfnha4EuuNrk",
  privateKey: "VYaC0blMCZy50QfjM9bGuDAOULqlyUEfBhxINKBKe1c",
  subject: "mailto:dev@duckbot.invalid",
};

export function resolveVapidKeys(env: {
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  VAPID_SUBJECT?: string;
  ENVIRONMENT?: string;
}): VapidKeys | null {
  if (env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY) {
    return {
      publicKey: env.VAPID_PUBLIC_KEY,
      privateKey: env.VAPID_PRIVATE_KEY,
      subject: env.VAPID_SUBJECT || "mailto:support@duckbot.invalid",
    };
  }
  return env.ENVIRONMENT === "production" ? null : DEV_VAPID_KEYS;
}

export function b64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function fromB64url(text: string): Uint8Array<ArrayBuffer> {
  const s = atob(text.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((text.length + 3) % 4));
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i += 1) out[i] = s.charCodeAt(i);
  return out;
}

function concat(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

const enc = new TextEncoder();

async function hkdf(
  salt: Uint8Array<ArrayBuffer>,
  ikm: Uint8Array<ArrayBuffer>,
  info: Uint8Array<ArrayBuffer>,
  length: number,
) {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, length * 8));
}

/** VAPID `Authorization` header value for one push service origin. */
export async function vapidAuthorization(endpoint: string, keys: VapidKeys, nowMs = Date.now()): Promise<string> {
  const pub = fromB64url(keys.publicKey);
  const jwk: JsonWebKey = {
    kty: "EC",
    crv: "P-256",
    x: b64url(pub.slice(1, 33)),
    y: b64url(pub.slice(33, 65)),
    d: keys.privateKey,
    ext: true,
  };
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const header = b64url(enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = b64url(
    enc.encode(
      JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(nowMs / 1000) + 12 * 3600, sub: keys.subject }),
    ),
  );
  const signature = new Uint8Array(
    await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(`${header}.${claims}`)),
  );
  return `vapid t=${header}.${claims}.${b64url(signature)}, k=${keys.publicKey}`;
}

/** RFC 8291 `aes128gcm` body for one subscription (single record). */
export async function encryptPayload(
  plaintext: Uint8Array,
  subscription: { p256dh: string; auth: string },
  random: { salt?: Uint8Array<ArrayBuffer>; keyPair?: CryptoKeyPair } = {},
): Promise<Uint8Array<ArrayBuffer>> {
  const uaPublic = fromB64url(subscription.p256dh);
  const authSecret = fromB64url(subscription.auth);
  const asKeys =
    random.keyPair ??
    ((await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair);
  const asPublic = new Uint8Array((await crypto.subtle.exportKey("raw", asKeys.publicKey)) as ArrayBuffer);
  const uaKey = await crypto.subtle.importKey("raw", uaPublic, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const shared = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: "ECDH", public: uaKey } as unknown as SubtleCryptoDeriveKeyAlgorithm,
      asKeys.privateKey,
      256,
    ),
  );
  const ikm = await hkdf(authSecret, shared, concat(enc.encode("WebPush: info\0"), uaPublic, asPublic), 32);
  const salt = random.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 12);
  const aes = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const record = concat(plaintext, new Uint8Array([2]));
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aes, record));
  const rs = new Uint8Array([0, 0, 16, 0]); // 4096
  return concat(salt, rs, new Uint8Array([asPublic.length]), asPublic, cipher);
}

export interface StoredSubscription {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export type PushOutcome = "sent" | "gone" | "failed";

/** Send one notification. `gone` (404/410) means the subscription must be deleted. */
export async function sendWebPush(
  subscription: StoredSubscription,
  payload: PushPayload,
  keys: VapidKeys,
  doFetch: typeof fetch = fetch,
  approvalDeadline?: () => number,
): Promise<PushOutcome> {
  const data =
    approvalDeadline && payload.kind === "approval-needed"
      ? {
          kind: payload.kind,
          deskItemId: payload.deskItemId,
          url: payload.url,
          bot: payload.approval?.bot,
          approvalId: payload.approval?.id,
        }
      : payload;
  const body = await encryptPayload(enc.encode(JSON.stringify(data)), subscription.keys);
  const authorization = await vapidAuthorization(subscription.endpoint, keys);
  const ttl = approvalDeadline ? Math.floor((approvalDeadline() - Date.now()) / 1000) : 86400;
  if (!(ttl > 0)) return "failed";
  const res = await doFetch(subscription.endpoint, {
    method: "POST",
    headers: {
      authorization,
      "content-encoding": "aes128gcm",
      "content-type": "application/octet-stream",
      ttl: String(Math.min(86400, ttl)),
      urgency: "high",
    },
    body,
    signal: AbortSignal.timeout(8000),
  });
  if (res.status === 404 || res.status === 410) return "gone";
  return res.ok ? "sent" : "failed";
}
