import { SEND_EMAIL_TOOL, SendEmailInput } from "@duckbot/domain";
import type { HarnessTool, ToolRuntime } from "../../tools/types";
import type { SendBotEmailResult } from "./store";

/**
 * `send_email` (M8). Action Class `send`: under every preset the User sees the native
 * send-preview Approval card (`Edit`, `Deny`, `Send`) before anything leaves Duck Bot. `Edit`
 * sends `editedArgs`; the server re-hashes them, so the approved input is exactly what is sent.
 */
export interface EmailToolPort {
  send(input: SendEmailInput, ctx: ToolRuntime): Promise<SendBotEmailResult>;
}

export function emailTools(port: EmailToolPort): HarnessTool[] {
  const tool: HarnessTool<SendEmailInput> = {
    name: SEND_EMAIL_TOOL,
    description:
      "Send one plain-text email from this Bot's own address. Set emailThreadId to reply inside an email thread. The User approves every email before it is sent.",
    source: "builtin",
    inputSchema: SendEmailInput,
    actionClass: "send",
    alwaysAsk: true,
    label: (i) => `Sending an email to ${i.to}`,
    summary: (i) => `Send email to ${i.to}`.slice(0, 200),
    execute: async (input, ctx) => port.send(input, ctx),
  };
  return [tool];
}
