import { z } from "zod/v4";
import { fcmAccount, fcmProvider } from "./fcm-config";

const token = z.string().trim().min(1);
const federated = z.object({ access_token: token });
const issued = z.object({ accessToken: token, expireTime: z.iso.datetime() });
const cache = new WeakMap<OidcTokenBinding, { access: string; expires: number }>();

/** Cache only the final FCM credential. Never share pending I/O between Worker requests. */
export async function fcmAccess(binding: OidcTokenBinding, request: typeof fetch) {
  const cached = cache.get(binding);
  if (cached && cached.expires > Date.now() + 60_000) return cached.access;

  const subjectToken = token.parse(await binding.getToken());
  const exchange = await request("https://sts.googleapis.com/v1/token", {
    method: "POST",
    redirect: "manual",
    signal: AbortSignal.timeout(8000),
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      grantType: "urn:ietf:params:oauth:grant-type:token-exchange",
      audience: fcmProvider,
      requestedTokenType: "urn:ietf:params:oauth:token-type:access_token",
      subjectTokenType: "urn:ietf:params:oauth:token-type:jwt",
      subjectToken,
      scope: "https://www.googleapis.com/auth/cloud-platform",
    }),
  });
  if (!exchange.ok) return null;
  const { access_token } = federated.parse(await exchange.json());
  const result = await request(
    `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${fcmAccount}:generateAccessToken`,
    {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(8000),
      headers: { "content-type": "application/json", authorization: "Bearer " + access_token },
      body: JSON.stringify({ scope: ["https://www.googleapis.com/auth/firebase.messaging"], lifetime: "3600s" }),
    },
  );
  if (!result.ok) return null;
  const { accessToken, expireTime } = issued.parse(await result.json());
  const expires = Date.parse(expireTime);
  if (expires <= Date.now() + 60_000) return null;
  cache.set(binding, { access: accessToken, expires });
  return accessToken;
}

export function invalidateFcmAccess(binding: OidcTokenBinding, access: string) {
  if (cache.get(binding)?.access === access) cache.delete(binding);
}
