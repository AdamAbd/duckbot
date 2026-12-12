/**
 * Built-in Vault envelope encryption (ADR 0008). Web Crypto only, so it runs in workerd and in
 * Node tests. Each Secret gets a fresh 256-bit data key (DEK). The value is sealed with the DEK
 * (AES-256-GCM); the DEK is wrapped with the master key (AES-256-GCM). Both use the Secret's
 * identity as additional authenticated data, so a ciphertext cannot be moved to another row.
 */

export interface SealedSecret {
  ciphertext: string;
  iv: string;
  wrappedKey: string;
  wrapIv: string;
}

/** DEV ONLY. Used when `ENVIRONMENT=development` and no master key is configured. */
export const DEV_VAULT_MASTER_KEY = "ZGV2LW9ubHktZHVja2JvdC12YXVsdC1rZXktMzJieXQ=";

const enc = new TextEncoder();
const dec = new TextDecoder();

export function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

export function fromBase64(value: string): Uint8Array<ArrayBuffer> {
  const s = atob(value);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i += 1) out[i] = s.charCodeAt(i);
  return out;
}

export async function importMasterKey(base64: string): Promise<CryptoKey> {
  const raw = fromBase64(base64);
  if (raw.length !== 32) throw new Error("Vault master key must be 32 bytes (base64)");
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}

async function aesEncrypt(key: CryptoKey, data: Uint8Array<ArrayBuffer>, aad: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc.encode(aad) }, key, data);
  return { ct: new Uint8Array(ct), iv };
}

async function aesDecrypt(key: CryptoKey, ct: Uint8Array<ArrayBuffer>, iv: Uint8Array<ArrayBuffer>, aad: string) {
  return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv, additionalData: enc.encode(aad) }, key, ct));
}

export async function sealSecret(master: CryptoKey, value: string, aad: string): Promise<SealedSecret> {
  const dekRaw = crypto.getRandomValues(new Uint8Array(32));
  const dek = await crypto.subtle.importKey("raw", dekRaw, "AES-GCM", false, ["encrypt"]);
  const sealed = await aesEncrypt(dek, enc.encode(value), aad);
  const wrapped = await aesEncrypt(master, dekRaw, aad);
  dekRaw.fill(0);
  return {
    ciphertext: toBase64(sealed.ct),
    iv: toBase64(sealed.iv),
    wrappedKey: toBase64(wrapped.ct),
    wrapIv: toBase64(wrapped.iv),
  };
}

export async function openSecret(master: CryptoKey, sealed: SealedSecret, aad: string): Promise<string> {
  const dekRaw = await aesDecrypt(master, fromBase64(sealed.wrappedKey), fromBase64(sealed.wrapIv), aad);
  const dek = await crypto.subtle.importKey("raw", dekRaw, "AES-GCM", false, ["decrypt"]);
  dekRaw.fill(0);
  return dec.decode(await aesDecrypt(dek, fromBase64(sealed.ciphertext), fromBase64(sealed.iv), aad));
}

/** Resolve the master key from Secrets Store, a plain secret, or (development only) the dev key. */
export async function resolveMasterKey(env: {
  VAULT_MASTER_KEY?: string;
  VAULT_MASTER_KEY_STORE?: { get(): Promise<string> };
  ENVIRONMENT?: string;
}): Promise<CryptoKey> {
  if (env.VAULT_MASTER_KEY_STORE) return importMasterKey(await env.VAULT_MASTER_KEY_STORE.get());
  if (env.VAULT_MASTER_KEY) return importMasterKey(env.VAULT_MASTER_KEY);
  if (env.ENVIRONMENT === "development") return importMasterKey(DEV_VAULT_MASTER_KEY);
  throw new Error("Vault master key is not configured");
}

export function secretAad(userId: string, secretId: string, name: string): string {
  return `duckbot-vault:v1:${userId}:${secretId}:${name}`;
}
