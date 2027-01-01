import { expect, it, vi } from "vite-plus/test";
import type { PushPayload } from "@duckbot/domain";
import { androidCredentials, androidData, sendAndroidPush } from "./android-push";

const payload: PushPayload = {
  kind: "approval-needed",
  title: "Private Bot name",
  body: "Needs your approval.",
  url: "/desk",
  deskItemId: "d1",
  approval: { bot: "chief", id: "a1" },
};

it("sends a fixed Android action payload and removes only unregistered devices", async () => {
  const secret = {
    project: "test-app",
    provider: "//iam.googleapis.com/test",
    oidc: { getToken: async () => "worker" },
  };
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ access_token: "federated" }))
    .mockResolvedValueOnce(
      Response.json({ accessToken: "test", expireTime: new Date(Date.now() + 3600000).toISOString() }),
    )
    .mockResolvedValueOnce(Response.json({}))
    .mockResolvedValueOnce(Response.json({ error: { details: [{ errorCode: "UNREGISTERED" }] } }, { status: 404 }))
    .mockResolvedValueOnce(new Response(null, { status: 503 }));
  const devices = ["android:first", "android:second", "android:third", "ios:skip"].map((s, i) => ({
    id: String(i),
    endpoint: "fcm:" + s,
  }));
  expect(await sendAndroidPush(secret, devices, payload, request)).toEqual([
    { id: "0", outcome: "sent" },
    { id: "1", outcome: "gone" },
    { id: "2", outcome: "failed" },
  ]);
  expect(request).toHaveBeenCalledTimes(5);
  const [target, init] = request.mock.calls[2]!;
  expect(target).toBe("https://fcm.googleapis.com/v1/projects/test-app/messages:send");
  if (typeof init?.body !== "string") throw new Error("Missing message");
  const { message } = JSON.parse(init.body);
  expect(message.token).toBe("first");
  expect(message.data).toEqual({
    title: "Duck Bot",
    message: "Needs your approval.",
    channelId: "needs_you",
    categoryId: "approval",
    body: JSON.stringify({ kind: "approval-needed", url: "/desk", deskItemId: "d1", bot: "chief", approvalId: "a1" }),
  });
});
it("omits actions for other notifications and makes no request with invalid credentials", async () => {
  expect(
    androidData({ kind: "secret-needed", title: "Duck Bot", body: "Needs a key to continue.", url: "/desk" }),
  ).not.toHaveProperty("categoryId");
  const request = vi.fn<typeof fetch>();
  expect(
    await sendAndroidPush(
      { project: "bad/path", access: "" },
      [{ id: "1", endpoint: "fcm:android:example" }],
      payload,
      request,
    ),
  ).toEqual([{ id: "1", outcome: "failed" }]);
  expect(request).not.toHaveBeenCalled();
});

it("limits temporary credentials to local development and skips the key exchange", async () => {
  const settings = { FCM_DEV_PROJECT_ID: "test-app", FCM_DEV_ACCESS_TOKEN: "test-access" };
  expect(androidCredentials({ ...settings, ENVIRONMENT: "production" })).toBeUndefined();
  expect(
    androidCredentials({ ...settings, ENVIRONMENT: "development", FCM_DEV_PROJECT_ID: "bad/path" }),
  ).toBeUndefined();
  expect(androidCredentials({ ENVIRONMENT: "development", FCM_DEV_PROJECT_ID: "test-app" })).toBeUndefined();
  const auth = androidCredentials({ ...settings, ENVIRONMENT: "development" });
  if (!auth) throw new Error("Missing test configuration");
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({}));
  expect(await sendAndroidPush(auth, [{ id: "phone", endpoint: "fcm:android:example" }], payload, request)).toEqual([
    { id: "phone", outcome: "sent" },
  ]);
  expect(request).toHaveBeenCalledExactlyOnceWith(
    "https://fcm.googleapis.com/v1/projects/test-app/messages:send",
    expect.objectContaining({ headers: expect.objectContaining({ authorization: "Bearer test-access" }) }),
  );
});

it("exchanges the production identity, caches the FCM token and refreshes it before expiry", async () => {
  const clock = vi.spyOn(Date, "now").mockReturnValue(1800000000000);
  try {
    const oidc = { getToken: vi.fn(async () => "worker") };
    expect(androidCredentials({ ENVIRONMENT: "production", FCM_OIDC: oidc })).toBeUndefined();
    const auth = androidCredentials({
      ENVIRONMENT: "production",
      FCM_OIDC: oidc,
      FCM_PROVIDER: "//iam.googleapis.com/test-provider",
      FCM_PROJECT_ID: "test-app",
    });
    if (!auth) throw new Error("Missing production identity");
    const request = vi.fn<typeof fetch>(async (url) => {
      if (typeof url !== "string") throw new Error("Expected a URL string");
      if (url.startsWith("https://sts.")) return Response.json({ access_token: "sts" });
      if (url.startsWith("https://iamcredentials.")) {
        return Response.json({ accessToken: "fcm", expireTime: new Date(Date.now() + 3600000).toISOString() });
      }
      return Response.json({});
    });
    const send = () => sendAndroidPush(auth, [{ id: "phone", endpoint: "fcm:android:test" }], payload, request);
    await send();
    await send();
    expect(oidc.getToken).toHaveBeenCalledTimes(1);
    const [sts, iam, fcm] = request.mock.calls;
    if (typeof sts?.[1]?.body !== "string" || typeof iam?.[1]?.body !== "string")
      throw new Error("Missing exchange body");
    expect(sts[0]).toBe("https://sts.googleapis.com/v1/token");
    expect(JSON.parse(sts[1].body)).toMatchObject({
      audience: "//iam.googleapis.com/test-provider",
      subjectToken: "worker",
    });
    expect(iam[0]).toBe(
      "https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/duckbot-fcm@test-app.iam.gserviceaccount.com:generateAccessToken",
    );
    for (const [, init] of request.mock.calls) expect(init?.redirect).toBe("manual");
    expect(iam[1]?.headers).toMatchObject({ authorization: "Bearer sts" });
    expect(JSON.parse(iam[1].body).scope).toEqual(["https://www.googleapis.com/auth/firebase.messaging"]);
    expect(fcm![1]?.headers).toMatchObject({ authorization: "Bearer fcm" });
    clock.mockReturnValue(1800003540000);
    await send();
    expect(oidc.getToken).toHaveBeenCalledTimes(2);
    request.mockResolvedValueOnce(new Response(null, { status: 401 }));
    await send();
    await send();
    expect(oidc.getToken).toHaveBeenCalledTimes(3);
  } finally {
    clock.mockRestore();
  }
});

it.each(["oidc", "sts", "iam", "expired"])("keeps subscriptions when %s fails", async (stage) => {
  const oidc = {
    getToken: async () => {
      if (stage === "oidc") throw new Error("unavailable");
      return "worker";
    },
  };
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      stage === "sts" ? new Response(null, { status: 403 }) : Response.json({ access_token: "sts" }),
    )
    .mockResolvedValueOnce(
      stage === "iam"
        ? new Response(null, { status: 403 })
        : Response.json({ accessToken: "expired", expireTime: "2020-01-01T00:00:00Z" }),
    );
  expect(
    await sendAndroidPush(
      { oidc, project: "test-app", provider: "//iam.googleapis.com/test" },
      [{ id: "phone", endpoint: "fcm:android:test" }],
      payload,
      request,
    ),
  ).toEqual([{ id: "phone", outcome: "failed" }]);
  expect(request).toHaveBeenCalledTimes(stage === "oidc" ? 0 : stage === "sts" ? 1 : 2);
});

it("sends a result with the Bot name, in the channel that each app version has, and without buttons (#228)", async () => {
  const url = "/desk?item=d1";
  for (const kind of ["routine-result", "channel-reply"] as const)
    expect(androidData({ kind, title: "Alex", body: "Finished something.", url, deskItemId: "d1" })).toEqual({
      title: "Alex",
      message: "Finished something.",
      channelId: "needs_you",
      body: JSON.stringify({ kind, url, deskItemId: "d1" }),
    });

  const auth = androidCredentials({
    ENVIRONMENT: "development",
    FCM_DEV_PROJECT_ID: "test-app",
    FCM_DEV_ACCESS_TOKEN: "test-access",
  })!;
  const ttl = async (sent: PushPayload) => {
    const request = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({}));
    await sendAndroidPush(auth, [{ id: "phone", endpoint: "fcm:android:example" }], sent, request);
    return JSON.parse(request.mock.calls[0]![1]!.body as string).message.android.ttl;
  };
  expect(await ttl({ kind: "routine-result", title: "Alex", body: "Finished something.", url })).toBe("86400s");
  expect(await ttl(payload)).toBe("300s");
});

it("limits Android delivery to the remaining Approval lifetime (#360)", async () => {
  const now = Date.parse("2027-01-01T12:00Z");
  vi.useFakeTimers({ toFake: ["Date"], now });
  try {
    const request = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({}));
    const send = () =>
      sendAndroidPush(
        { project: "test-app", access: "test-access" },
        [{ id: "phone", endpoint: "fcm:android:example" }],
        payload,
        request,
        () => now + 86400000,
      );
    await send();
    vi.setSystemTime(now + 86397500);
    await send();
    vi.setSystemTime(now + 86400000);
    await send();
    expect(request.mock.calls.map(([, init]) => JSON.parse(init!.body as string).message.android.ttl)).toEqual([
      "86400s",
      "2s",
    ]);
  } finally {
    vi.useRealTimers();
  }
});
