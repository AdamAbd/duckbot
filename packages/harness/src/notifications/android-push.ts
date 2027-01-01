import { isResultNotification, type PushPayload } from "@duckbot/domain";
import { z } from "zod/v4";
import type { HarnessEnv } from "../env";
import { fcmAccess, invalidateFcmAccess } from "./fcm-auth";
import type { PushOutcome } from "./web-push";

/** Expo reads the action category and the JSON body from an Android data message. */
export function androidData(payload: PushPayload) {
  const { approval, kind, url, deskItemId } = payload;
  // Google can read an Android message. Only a result has the Bot name (#228).
  return {
    title: isResultNotification(kind) ? payload.title : "Duck Bot",
    message: payload.body,
    // An earlier app has only this channel.
    channelId: "needs_you",
    ...(approval ? { categoryId: "approval" } : {}),
    body: JSON.stringify({
      kind,
      url,
      deskItemId,
      ...(approval ? { bot: approval.bot, approvalId: approval.id } : {}),
    }),
  };
}

const temporary = z.object({ project: z.string().regex(/^[a-z0-9-]+$/), access: z.string().trim().min(1) });
export function androidCredentials(
  env: Pick<
    HarnessEnv,
    "ENVIRONMENT" | "FCM_DEV_PROJECT_ID" | "FCM_DEV_ACCESS_TOKEN" | "FCM_OIDC" | "FCM_PROVIDER" | "FCM_PROJECT_ID"
  >,
) {
  if (env.ENVIRONMENT === "development" && env.FCM_DEV_PROJECT_ID) {
    const auth = temporary.safeParse({ project: env.FCM_DEV_PROJECT_ID, access: env.FCM_DEV_ACCESS_TOKEN });
    return auth.success ? auth.data : undefined;
  }
  if (
    env.ENVIRONMENT === "production" &&
    env.FCM_OIDC &&
    env.FCM_PROVIDER &&
    env.FCM_PROJECT_ID &&
    /^[a-z0-9-]+$/.test(env.FCM_PROJECT_ID)
  )
    return { oidc: env.FCM_OIDC, provider: env.FCM_PROVIDER, project: env.FCM_PROJECT_ID };
}

/** Use one access token for all Android devices of this User. Keep failures separate from Web Push. */
export async function sendAndroidPush(
  auth: { oidc: OidcTokenBinding; provider: string; project: string } | z.infer<typeof temporary>,
  devices: { id: string; endpoint: string }[],
  payload: PushPayload,
  request: typeof fetch = fetch,
  approvalDeadline?: () => number,
) {
  const android = devices.filter((d) => d.endpoint.startsWith("fcm:android:"));
  if (!android.length) return [];
  let access: string | null = null;
  const { project } = auth;
  try {
    access =
      "oidc" in auth ? await fcmAccess(auth.oidc, auth.provider, project, request) : temporary.parse(auth).access;
  } catch {
    /* Do not log credentials or provider responses. */
  }
  const endpoint = `https://fcm.googleapis.com/v1/projects/${project}/messages:send`;
  const deliver = async (device: string): Promise<PushOutcome> => {
    if (!access) return "failed";
    try {
      // Credentials can take time. Check the Approval again immediately before delivery.
      const ttl = approvalDeadline
        ? Math.min(86400, Math.floor((approvalDeadline() - Date.now()) / 1000))
        : isResultNotification(payload.kind)
          ? 86400
          : 300;
      if (!(ttl > 0)) return "failed";
      const result = await request(endpoint, {
        method: "POST",
        redirect: "manual",
        signal: AbortSignal.timeout(8000),
        headers: { "content-type": "application/json", authorization: "Bearer " + access },
        body: JSON.stringify({
          message: {
            token: device.slice("fcm:android:".length),
            android: { priority: "HIGH", ttl: `${ttl}s` },
            data: androidData(payload),
          },
        }),
      });
      if (result.status === 401 && "oidc" in auth) invalidateFcmAccess(auth.oidc, access);
      if (result.ok) return "sent";
      if (result.status === 404) {
        const error = (await result.json()) as { error?: { details?: { errorCode?: string }[] } };
        if (error.error?.details?.some((d) => d.errorCode === "UNREGISTERED")) return "gone";
      }
    } catch {
      /* Keep the subscription after a temporary error. */
    }
    return "failed";
  };
  return Promise.all(android.map(async (d) => ({ id: d.id, outcome: await deliver(d.endpoint) })));
}
