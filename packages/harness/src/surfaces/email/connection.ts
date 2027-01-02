import { z } from "zod";
import { receiveRecord } from "@duckbot/domain";
import type { ConnectEmail, EmailConnection } from "@duckbot/domain";
import type { SealedSecret } from "../../permissions/vault-crypto";
import { checkDomain, connectDomain, requestResend, ResendFailure } from "./resend";
import { resendSender, type OutboundEmail } from "./sender";

export type StoredEmail = {
  view: EmailConnection;
  id: string;
  attempt: number;
  hook?: { token: string; id: string; secret: SealedSecret };
  sealed?: SealedSecret;
};
interface EmailPort {
  origin?: string;
  read(): Promise<StoredEmail | undefined>;
  write(state: StoredEmail): Promise<void>;
  clear(): Promise<void>;
  seal(key: string, id: string): Promise<SealedSecret>;
  open(value: SealedSecret, id: string): Promise<string>;
  claim(domain: string | null, token?: string): Promise<boolean>;
  schedule(seconds: number, id: string, attempt: number): Promise<void>;
  transport: typeof fetch;
}

const intervals = [30, 60, 120, 240, 480, 960, 1800, 3600, 7200, 14400, 28800, 43200];

export class ResendConnection {
  constructor(private readonly port: EmailPort) {}
  async view() {
    return (await this.port.read())?.view;
  }

  async upgrade() {
    const current = await this.port.read();
    if (this.port.origin && current?.sealed && !current.hook) await this.refresh(current, false);
    return this.view();
  }

  private async enable(state: StoredEmail, key: string) {
    if (!this.port.origin || state.hook) return;
    const { transport, origin } = this.port;
    const endpoint = new URL("/api/webhooks/resend/" + crypto.randomUUID(), origin);
    if (endpoint.protocol !== "https:") throw new ResendFailure();
    await requestResend(
      key,
      "/domains/" + state.id,
      transport,
      { capabilities: { receiving: "enabled" } },
      undefined,
      "PATCH",
    );
    const hook = z
      .object({ id: z.string().regex(/^[a-zA-Z0-9-]+$/), signing_secret: z.string().startsWith("whsec_") })
      .safeParse(
        await requestResend(key, "/webhooks", transport, { endpoint: endpoint.href, events: ["email.received"] }).catch(
          (error: ResendFailure) => {
            // The Free plan of Resend has one webhook.
            const refused = error.status >= 400 && error.status < 500 && ![401, 429].includes(error.status);
            throw refused ? new ResendFailure(error.status, "webhook_refused") : error;
          },
        ),
      );
    if (!hook.success) throw new ResendFailure();
    const token = endpoint.pathname.split("/").at(-1)!;
    state.hook = { token, id: hook.data.id, secret: await this.port.seal(hook.data.signing_secret, token) };
    state.view.receiving = false;
    await this.port.write(state);
  }

  async change(input: ConnectEmail) {
    const current = await this.port.read();
    if (input.action === "disconnect") {
      if (current?.hook && current.sealed) {
        const key = await this.port.open(current.sealed, current.id);
        try {
          await requestResend(key, "/webhooks/" + current.hook.id, this.port.transport, undefined, undefined, "DELETE");
        } catch (error) {
          if (!(error instanceof ResendFailure && error.status === 404)) throw error;
        }
      }
      // A setup that never finished leaves nothing behind: the operator address stays in use.
      if (!current?.view.inUse) return this.port.clear();
      await this.port.write({
        view: { domain: "", status: "disconnected", records: [], inUse: true },
        id: "",
        attempt: 0,
      });
      await this.port.claim(null);
      return;
    }
    if (input.action === "check") {
      if (current?.sealed && (!current.view.receiving || current.view.status !== "verified"))
        await this.refresh(current, true);
      return;
    }
    if (current?.sealed) throw new Error("Disconnect Resend first.");
    const { domain, key } = input;
    const { id, records, status } = await connectDomain(key, domain, this.port.transport);
    const sealed = await this.port.seal(key, id);
    const state = { id, sealed, view: { domain, records, status, inUse: !!current?.view.inUse }, attempt: 0 };
    await this.save(state, !this.port.origin);
    if (this.port.origin) {
      if (records.some(receiveRecord)) {
        // Sending works without the webhook. The next check tries again and shows the reason.
        await this.enable(state, key).catch(() => {});
        await this.save(state);
      } else await this.refresh(state, false);
    }
  }

  private async save(state: StoredEmail, schedule = true) {
    const { view, id, attempt } = state;
    if (view.status === "verified") {
      if (!(await this.port.claim(view.domain, state.hook?.token)))
        throw new Error("This domain is already connected.");
      view.inUse = true;
    }
    if (state.hook)
      view.receiving =
        view.status === "verified" && view.records.some((r) => receiveRecord(r) && r.status === "verified");
    if (schedule && (view.status === "waiting" || view.receiving === false)) {
      const delay = intervals[attempt];
      if (delay) await this.port.schedule(delay, id, attempt);
      else if (view.status === "waiting") view.status = "failed";
    }
    await this.port.write(state);
  }

  async tick(id: string, attempt: number) {
    const current = await this.port.read();
    if (
      current?.id !== id ||
      current.attempt !== attempt ||
      (current.view.status !== "waiting" && current.view.receiving !== false)
    )
      return;
    await this.refresh(current, false);
  }

  private async refresh(current: StoredEmail, manual: boolean) {
    if (!current.sealed) return;
    const pending = current.view.status === "waiting";
    const { domain, inUse } = current.view;
    let refused: unknown;
    try {
      const key = await this.port.open(current.sealed, current.id);
      // A failure of receiving must never stop a connection that sends.
      await this.enable(current, key).catch((error: unknown) => (refused = error));
      const result = await checkDomain(key, domain, current.id, this.port.transport);
      current.view = { domain, status: result.status, records: result.records, inUse };
    } catch (error) {
      if (error instanceof ResendFailure && [401, 403, 404].includes(error.status)) current.view.status = "failed";
      if (manual) throw error;
    }
    if (!manual && (pending || current.hook)) current.attempt++;
    else if (current.attempt >= intervals.length) current.attempt = 0;
    try {
      await this.save(current, !manual || !pending);
    } catch {
      current.view.status = "failed";
      await this.port.write(current);
    }
    if (manual && refused) throw refused;
  }

  async send(mail: OutboundEmail, idempotency: string) {
    const current = await this.port.read();
    if (!current?.sealed || current.view.status !== "verified" || !mail.from.email.endsWith("@" + current.view.domain))
      throw new ResendFailure();
    const apiKey = await this.port.open(current.sealed, current.id);
    return resendSender({ apiKey, fetch: this.port.transport }).send(mail, idempotency);
  }
}
