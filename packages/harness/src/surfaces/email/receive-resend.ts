import {
  ChatFile,
  MAX_CHAT_FILES,
  pictureInfo,
  authorizeSender,
  bareAddress,
  normalizeMessageId,
} from "@duckbot/domain";
import { addressParser, type Email } from "postal-mime";
import { z } from "zod";
import { logEvent } from "../../observability/log";
import { automaticMail, processInboundEmail, type EmailOwner, type InboundEmailPort } from "./inbound";
import { requestResend, ResendFailure } from "./resend";

export type ResendEvent = { raw: ArrayBuffer; id: string; timestamp: string; signature: string };
type Delivery = {
  save: (bot: string, file: ChatFile, bytes: Uint8Array<ArrayBuffer>) => Promise<void>;
  secret: string;
  key: string;
  transport: typeof fetch;
  port: InboundEmailPort;
  owner: EmailOwner;
  ready?: boolean;
  now: number;
};

async function authentic(event: ResendEvent, secret: string, now: number) {
  const { raw, id, timestamp, signature } = event;
  if (
    !/^[\w-]{1,128}$/.test(id) ||
    !/^\d{10}$/.test(timestamp) ||
    Math.abs(now - Number(timestamp)) > 300 ||
    !secret.startsWith("whsec_")
  )
    return false;
  const key = await crypto.subtle.importKey(
    "raw",
    Uint8Array.from(atob(secret.slice(6)), (c) => c.charCodeAt(0)),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const data = await new Blob([id + "." + timestamp + ".", raw]).arrayBuffer();
  for (const part of signature.split(" ").slice(0, 8)) {
    if (!/^v1,[A-Za-z0-9+/]{43}=$/.test(part)) continue;
    const mac = Uint8Array.from(atob(part.slice(3)), (c) => c.charCodeAt(0));
    if (await crypto.subtle.verify("HMAC", key, mac, data)) return true;
  }
  return false;
}
const attachmentPage = z.object({
  has_more: z.boolean(),
  data: z.array(
    z.object({
      id: z.string(),
      filename: z.string().nullable(),
      content_type: z.string(),
      size: z.number(),
      download_url: z.string(),
    }),
  ),
});
async function attachments(delivery: Delivery, path: string, count: number) {
  const { key, transport } = delivery;
  const files: { file: ChatFile; bytes: Uint8Array<ArrayBuffer> }[] = [];
  if (!count) return files;
  const page = attachmentPage.safeParse(await requestResend(key, path + "/attachments", transport));
  if (!page.success || (!page.data.has_more && page.data.data.length !== count)) throw new ResendFailure();
  for (const item of page.data.data.slice(0, MAX_CHAT_FILES)) {
    const file = ChatFile.safeParse({
      id: item.id,
      name: item.filename,
      mime: item.content_type.split(";")[0],
      size: item.size,
    });
    if (!file.success) continue;
    const url = new URL(item.download_url);
    if (
      url.origin !== "https://cdn.resend.app" ||
      url.username ||
      url.password ||
      url.pathname !== path.slice("/emails/receiving".length) + "/attachments/" + item.id
    )
      continue;
    const response = await transport(url.href, { redirect: "manual", signal: AbortSignal.timeout(10000) });
    if (!response.ok || !response.body) throw new ResendFailure();
    const bytes = new Uint8Array(item.size);
    const reader = response.body.getReader();
    let offset = 0;
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      if (offset + chunk.value.byteLength > bytes.length) {
        void reader.cancel().catch(() => {});
        throw new ResendFailure();
      }
      bytes.set(chunk.value, offset);
      offset += chunk.value.byteLength;
    }
    if (offset !== item.size) throw new ResendFailure();
    const picture = file.data.mime.startsWith("image/") ? pictureInfo(bytes) : undefined;
    if (picture !== null) files.push({ file: { ...file.data, ...picture }, bytes });
  }
  return files;
}
const notification = z.object({
  type: z.literal("email.received"),
  data: z.object({ email_id: z.string().regex(/^[a-zA-Z0-9-]{1,100}$/) }),
});
const addresses = z.array(z.string()).nullish();
const received = z.object({
  id: z.string(),
  from: z.string(),
  to: addresses,
  cc: addresses,
  bcc: addresses,
  subject: z.string().nullish(),
  text: z.string().nullish(),
  html: z.string().nullish(),
  message_id: z.string().nullish(),
  headers: z.record(z.string(), z.string()).nullish(),
  authentication: z.object({ dmarc: z.string(), spf: z.string(), dkim: z.string() }).nullish(),
  attachments: z.array(z.unknown()).nullish(),
});

/** False means a bad signature. Only a permanent refusal gets an acknowledgement. */
export async function receiveResend(event: ResendEvent, delivery: Delivery) {
  const { secret, key, transport, port, owner, now } = delivery;
  if (!(await authentic(event, secret, now))) return false;
  if (delivery.ready === false) throw new ResendFailure();
  const notice = notification.safeParse(
    JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(event.raw)),
  );
  if (!notice.success) return true;
  const id = notice.data.data.email_id;
  const path = "/emails/receiving/" + id;
  const result = received.safeParse(await requestResend(key, path, transport));
  if (!result.success || result.data.id !== id) throw new ResendFailure();
  const mail = result.data;
  const from = addressParser(mail.from);
  if (from.length !== 1 || !from[0]?.address) return true;
  // Resend computes authentication at receipt. SPF and DKIM have no domain for an alignment check.
  const verdict = mail.authentication?.dmarc;
  if (verdict === "processing_failed") throw new ResendFailure();
  const sender = authorizeSender({
    from: from[0].address,
    allowed: [owner.accountEmail, ...owner.allowedSenders],
    requireAuth: true,
    authenticationResults: verdict === "pass" ? "dmarc=pass" : "dmarc=fail",
  });
  if (!sender.ok) {
    logEvent("warn", "email.rejected", { reason: sender.reason });
    return true;
  }
  if (sender.sender.endsWith("@" + port.domain)) return true;
  const headers = new Map(Object.entries(mail.headers ?? {}).map(([name, value]) => [name.toLowerCase(), value]));
  if (automaticMail((name) => headers.get(name))) return true;
  const email: Email = {
    headers: [],
    headerLines: [],
    attachments: [],
    from: from[0],
    subject: mail.subject ?? "",
    text: mail.text ?? "",
    html: mail.html ?? "",
    messageId: normalizeMessageId(mail.message_id) ?? id + "@resend.invalid",
    inReplyTo: headers.get("in-reply-to"),
    references: headers.get("references"),
  };
  let files: Awaited<ReturnType<typeof attachments>> | undefined;
  const seen = new Set<string>();
  for (const recipient of [...(mail.to ?? []), ...(mail.cc ?? []), ...(mail.bcc ?? [])]) {
    const to = bareAddress(recipient);
    if (!to?.endsWith("@" + port.domain)) continue;
    const slug = to.split("@")[0]!.split("+")[0]!;
    if (!/^[a-z0-9-]+$/.test(slug) || seen.has(slug)) continue;
    seen.add(slug);
    const bot = await port.findBot(owner.userId, slug);
    if (!bot) continue;
    files ??= await attachments(delivery, path, mail.attachments?.length ?? 0);
    for (const { file, bytes } of files) await delivery.save(bot.id, file, bytes);
    await processInboundEmail(
      {
        to,
        verified: {
          files: files.map((f) => f.file),
          userId: owner.userId,
          botId: bot.id,
          sender: sender.sender,
          email,
        },
      },
      port,
    );
  }
  return true;
}
