import { describe, expect, it, vi } from "vite-plus/test";
import {
  b64url,
  DEV_VAPID_KEYS,
  encryptPayload,
  fromB64url,
  resolveVapidKeys,
  sendWebPush,
  vapidAuthorization,
} from "./web-push";

async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, length: number) {
  const key = await crypto.subtle.importKey("raw", ikm as BufferSource, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: "HKDF", hash: "SHA-256", salt: salt as BufferSource, info: info as BufferSource },
      key,
      length * 8,
    ),
  );
}

const enc = new TextEncoder();
const cat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
};

/** User agent side of RFC 8291, to prove the server body decrypts. */
async function decrypt(body: Uint8Array, ua: CryptoKeyPair, uaPublic: Uint8Array, auth: Uint8Array) {
  const salt = body.slice(0, 16);
  const idlen = body[20]!;
  const asPublic = body.slice(21, 21 + idlen);
  const cipher = body.slice(21 + idlen);
  const asKey = await crypto.subtle.importKey("raw", asPublic, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const shared = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: "ECDH", public: asKey } as unknown as SubtleCryptoDeriveKeyAlgorithm,
      ua.privateKey,
      256,
    ),
  );
  const ikm = await hkdf(auth, shared, cat(enc.encode("WebPush: info\0"), uaPublic, asPublic), 32);
  const cek = await hkdf(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 12);
  const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["decrypt"]);
  const plain = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: nonce }, key, cipher));
  expect(plain[plain.length - 1]).toBe(2);
  return new TextDecoder().decode(plain.slice(0, -1));
}

async function subscriber() {
  const ua = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, [
    "deriveBits",
  ])) as CryptoKeyPair;
  const uaPublic = new Uint8Array((await crypto.subtle.exportKey("raw", ua.publicKey)) as ArrayBuffer);
  const auth = crypto.getRandomValues(new Uint8Array(16));
  return { ua, uaPublic, auth, keys: { p256dh: b64url(uaPublic), auth: b64url(auth) } };
}

describe("Web Push", () => {
  it("encrypts an aes128gcm body that the browser can decrypt", async () => {
    const s = await subscriber();
    const body = await encryptPayload(enc.encode('{"kind":"approval"}'), s.keys);
    expect(await decrypt(body, s.ua, s.uaPublic, s.auth)).toBe('{"kind":"approval"}');
  });

  it("signs a VAPID ES256 JWT for the push service origin", async () => {
    const keys = resolveVapidKeys({ ENVIRONMENT: "development" })!;
    expect(keys.publicKey).toBe(DEV_VAPID_KEYS.publicKey);
    const header = await vapidAuthorization("https://push.example.com/send/abc", keys, Date.UTC(2026, 11, 10));
    const m = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(header)!;
    const claims = JSON.parse(new TextDecoder().decode(fromB64url(m[2]!))) as { aud: string; exp: number };
    expect(claims.aud).toBe("https://push.example.com");
    const pub = await crypto.subtle.importKey("raw", fromB64url(m[4]!), { name: "ECDSA", namedCurve: "P-256" }, false, [
      "verify",
    ]);
    const ok = await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      pub,
      fromB64url(m[3]!),
      enc.encode(`${m[1]}.${m[2]}`),
    );
    expect(ok).toBe(true);
  });

  it("production without VAPID secrets sends nothing", () => {
    expect(resolveVapidKeys({ ENVIRONMENT: "production" })).toBeNull();
  });

  it("reports gone subscriptions and carries no chat text", async () => {
    const s = await subscriber();
    const keys = resolveVapidKeys({ ENVIRONMENT: "development" })!;
    const seen: RequestInit[] = [];
    const outcome = await sendWebPush(
      { endpoint: "https://push.example.com/send/x", keys: s.keys },
      { kind: "approval-needed", title: "Chief of Staff", body: "Needs your approval.", url: "/desk" },
      keys,
      (async (_url: string, init: RequestInit) => {
        seen.push(init);
        return new Response(null, { status: 410 });
      }) as unknown as typeof fetch,
    );
    expect(outcome).toBe("gone");
    const plain = await decrypt(new Uint8Array(seen[0]!.body as ArrayBuffer), s.ua, s.uaPublic, s.auth);
    expect(JSON.parse(plain)).toEqual({
      kind: "approval-needed",
      title: "Chief of Staff",
      body: "Needs your approval.",
      url: "/desk",
    });
  });
});

it("limits Web Push to the open Approval lifetime and excludes names (#360)", async () => {
  const s = await subscriber();
  const keys = resolveVapidKeys({ ENVIRONMENT: "development" })!;
  const seen: RequestInit[] = [];
  const send = (remaining: number) =>
    sendWebPush(
      { endpoint: "https://push.example.com/send/x", keys: s.keys },
      {
        kind: "approval-needed",
        title: "Private",
        body: "Needs your approval.",
        url: "/desk",
        deskItemId: "d1",
        approval: { bot: "bot_1", id: "apr_1" },
      },
      keys,
      async (_url, init) => {
        seen.push(init!);
        return new Response(null, { status: 201 });
      },
      () => remaining,
    );
  const clock = vi.spyOn(Date, "now").mockReturnValue(10000);
  try {
    await send(Date.now() + 86400000);
    await send(Date.now() + 3999);
    await send(Date.now());
    await send(0);
    expect(seen.map((r) => new Headers(r.headers).get("ttl"))).toEqual(["86400", "3"]);
    const plain = await decrypt(new Uint8Array(seen[0]!.body as ArrayBuffer), s.ua, s.uaPublic, s.auth);
    expect(JSON.parse(plain)).toEqual({
      kind: "approval-needed",
      bot: "bot_1",
      approvalId: "apr_1",
      deskItemId: "d1",
      url: "/desk",
    });
  } finally {
    clock.mockRestore();
  }
});
