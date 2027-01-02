import { receiveRecord, EmailRecord } from "@duckbot/domain";
import { z } from "zod";

export class ResendFailure extends Error {
  constructor(
    readonly status = 0,
    readonly reason = "",
    readonly retryMs = 0,
  ) {
    super(
      status === 401 && reason === "restricted_api_key"
        ? "This key can only send. Make a key with Full access."
        : reason === "webhook_refused"
          ? "Resend did not add a webhook for incoming email. Your plan can have a limit."
          : status === 401 || status === 403
            ? "Check your Resend key and its permissions."
            : "Could not connect to Resend. Try again.",
    );
  }
}

export async function requestResend(
  key: string,
  path: string,
  transport: typeof fetch,
  body?: unknown,
  idempotency?: string,
  method = body === undefined ? "GET" : "POST",
) {
  const signal = AbortSignal.timeout(10000);
  try {
    const response = await transport("https://api.resend.com" + path, {
      method,
      redirect: "manual",
      signal,
      headers: {
        authorization: "Bearer " + key,
        "content-type": "application/json",
        ...(idempotency ? { "Idempotency-Key": idempotency } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const reader = response.body?.getReader();
    if (!reader || (response.status >= 300 && response.status < 400)) throw new ResendFailure();
    const decoder = new TextDecoder();
    let text = "";
    let remaining = 256 * 1024;
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      remaining -= chunk.value.byteLength;
      if (remaining < 0) {
        void reader.cancel().catch(() => {});
        throw new ResendFailure();
      }
      text += decoder.decode(chunk.value, { stream: true });
    }
    const data: unknown = JSON.parse(text + decoder.decode());
    if (!response.ok) {
      const name = z
        .object({ name: z.enum(["restricted_api_key", "daily_quota_exceeded", "rate_limit_exceeded"]) })
        .safeParse(data);
      throw new ResendFailure(
        response.status,
        name.data?.name,
        Math.min(30000, Number(response.headers.get("retry-after")) * 1000 || 0),
      );
    }
    if (JSON.stringify(data).includes(key)) throw new ResendFailure();
    return data;
  } catch (error) {
    throw error instanceof ResendFailure ? error : new ResendFailure();
  }
}

const identity = z.object({ id: z.string().regex(/^[a-zA-Z0-9-]+$/), name: z.string() });
const page = z.object({ data: z.array(identity), has_more: z.boolean().optional() });
const details = identity.extend({
  status: z.string(),
  records: z.array(EmailRecord),
  capabilities: z.object({ sending: z.string() }).optional(),
});

function readDomain(raw: unknown, domain: string, id?: string) {
  const result = details.safeParse(raw);
  if (!result.success || result.data.name !== domain || (id && result.data.id !== id)) throw new ResendFailure();
  const data = result.data;
  const send = data.records.filter((r) => !receiveRecord(r) && ["SPF", "DKIM"].includes(r.record));
  const independent =
    data.records.some(receiveRecord) && send.some((r) => r.record === "DKIM") && send.some((r) => r.record === "SPF");
  const status =
    data.capabilities?.sending === "disabled" ||
    (independent ? send.some((r) => r.status === "failed") : data.status === "failed")
      ? ("failed" as const)
      : (independent ? send.every((r) => r.status === "verified") : data.status === "verified")
        ? ("verified" as const)
        : ("waiting" as const);
  return { id: data.id, status, records: data.records };
}

export async function checkDomain(key: string, domain: string, id: string, transport = fetch) {
  return readDomain(await requestResend(key, "/domains/" + id, transport), domain, id);
}

export async function connectDomain(key: string, domain: string, transport = fetch) {
  let cursor = "";
  for (let i = 0; i < 20; i++) {
    const result = page.safeParse(await requestResend(key, "/domains?limit=100" + cursor, transport));
    if (!result.success) throw new ResendFailure();
    const existing = result.data.data.find((item) => item.name === domain);
    if (existing || !result.data.has_more) {
      const state = existing
        ? await checkDomain(key, domain, existing.id, transport)
        : readDomain(await requestResend(key, "/domains", transport, { name: domain }), domain);
      if (state.status === "waiting") await requestResend(key, "/domains/" + state.id + "/verify", transport, {});
      return state;
    }
    const last = result.data.data.at(-1);
    if (!last) break;
    cursor = "&after=" + last.id;
  }
  throw new ResendFailure();
}
