import { messagingTool, type MessagingAdapter } from "../messaging";
import { emailAdapter, type MailDelivery, type MailIdentity, type MailFailure } from "./inbound";
import { SEND_EMAIL_TOOL, SendEmailInput } from "@duckbot/domain";
import type { HarnessTool, ToolRuntime } from "../../tools/types";
import type { SendBotEmailResult } from "./store";

/**
 * `send_email` (M8). Action Class `send`: under every preset the User sees the native
 * send-preview Approval card (`Edit`, `Deny`, `Send`) before anything leaves Duck Bot. `Edit`
 * sends `editedArgs`; the server re-hashes them, so the approved input is exactly what is sent.
 */
export interface EmailToolPort {
  from?(): Promise<string>;
  send(input: SendEmailInput, ctx: ToolRuntime): Promise<SendBotEmailResult>;
  failed?(result: Exclude<SendBotEmailResult, { status: "sent" }>, ctx: ToolRuntime): Promise<void>;
}

export function emailTools(port: EmailToolPort): HarnessTool[] {
  const adapter: MessagingAdapter<MailDelivery, MailIdentity, SendEmailInput, MailFailure> = {
    ...emailAdapter,
    async send(input, ctx) {
      const result = await port.send(input, ctx);
      if (result.status !== "sent" && !ctx.signal.aborted) await port.failed?.(result, ctx);
      return result;
    },
  };
  const tool = messagingTool(adapter, {
    name: SEND_EMAIL_TOOL,
    description:
      "Send one plain-text email from this Bot's own address. Set emailThreadId to reply inside an email thread. The User approves every email before it is sent.",
    inputSchema: SendEmailInput,
    label: (i) => `Sending an email to ${i.to}`,
  });
  if (port.from) tool.approvalInput = async (input) => ({ ...SendEmailInput.parse(input), from: await port.from!() });
  return [tool];
}
