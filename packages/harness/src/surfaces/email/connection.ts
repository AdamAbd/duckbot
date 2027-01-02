import type { ConnectEmail, EmailConnection } from "@duckbot/domain";
import type { SealedSecret } from "../../permissions/vault-crypto";
import { checkDomain, connectDomain, ResendFailure } from "./resend";
import { resendSender, type OutboundEmail } from "./sender";

export type StoredEmail = {
  view: EmailConnection;
  id: string;
  attempt: number;
  sealed?: SealedSecret;
};
interface EmailPort {
  read(): Promise<StoredEmail | undefined>;
  write(state: StoredEmail): Promise<void>;
  clear(): Promise<void>;
  seal(key: string, id: string): Promise<SealedSecret>;
  open(value: SealedSecret, id: string): Promise<string>;
  claim(domain: string | null): Promise<boolean>;
  schedule(seconds: number, id: string, attempt: number): Promise<void>;
  transport: typeof fetch;
}

const intervals = [30, 60, 120, 240, 480, 960, 1800, 3600, 7200, 14400, 28800, 43200];

export class ResendConnection {
  constructor(private readonly port: EmailPort) {}
  async view() {
    return (await this.port.read())?.view;
  }

  async change(input: ConnectEmail) {
    const current = await this.port.read();
    if (input.action === "disconnect") {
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
      if (current?.sealed && current.view.status !== "verified") await this.refresh(current, true);
      return;
    }
    if (current?.sealed) throw new Error("Disconnect Resend first.");
    const { domain, key } = input;
    const { id, records, status } = await connectDomain(key, domain, this.port.transport);
    const sealed = await this.port.seal(key, id);
    await this.save({ id, sealed, view: { domain, records, status, inUse: !!current?.view.inUse }, attempt: 0 });
  }

  private async save(state: StoredEmail, schedule = true) {
    const { view, id, attempt } = state;
    if (view.status === "verified") {
      if (!(await this.port.claim(view.domain))) throw new Error("This domain is already connected.");
      view.inUse = true;
    }
    if (schedule && view.status === "waiting") {
      const delay = intervals[attempt];
      if (delay) await this.port.schedule(delay, id, attempt);
      else view.status = "failed";
    }
    await this.port.write(state);
  }

  async tick(id: string, attempt: number) {
    const current = await this.port.read();
    if (current?.id !== id || current.attempt !== attempt || current.view.status !== "waiting") return;
    await this.refresh(current, false);
  }

  private async refresh(current: StoredEmail, manual: boolean) {
    if (!current.sealed) return;
    const pending = current.view.status === "waiting";
    const { domain, inUse } = current.view;
    try {
      const key = await this.port.open(current.sealed, current.id);
      const result = await checkDomain(key, domain, current.id, this.port.transport);
      current.view = { domain, status: result.status, records: result.records, inUse };
    } catch (error) {
      if (error instanceof ResendFailure && [401, 403, 404].includes(error.status)) current.view.status = "failed";
      if (manual) throw error;
    }
    if (!manual) current.attempt++;
    else if (current.attempt >= intervals.length) current.attempt = 0;
    try {
      await this.save(current, !manual || !pending);
    } catch {
      current.view.status = "failed";
      await this.port.write(current);
    }
  }

  async send(mail: OutboundEmail, idempotency: string) {
    const current = await this.port.read();
    if (!current?.sealed || current.view.status !== "verified" || !mail.from.email.endsWith("@" + current.view.domain))
      throw new ResendFailure();
    const apiKey = await this.port.open(current.sealed, current.id);
    return resendSender({ apiKey, fetch: this.port.transport }).send(mail, idempotency);
  }
}
