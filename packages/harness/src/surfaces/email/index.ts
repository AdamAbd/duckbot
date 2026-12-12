export {
  emailSystemPrompt,
  processInboundEmail,
  readableBody,
  rejectText,
  type EmailOwner,
  type EmailThreadRef,
  type InboundEmailPort,
  type InboundRejectReason,
  type InboundResult,
} from "./inbound";
export {
  cloudflareSender,
  DAILY_LIMIT_KEY,
  dailyLimitReached,
  EmailSendError,
  FAKE_LIMIT_KEY,
  FAKE_OUTBOX_KEY,
  fakeOutboxSender,
  markDailyLimit,
  resendSender,
  type EmailSender,
  type FakeOutboxEntry,
  type OutboundEmail,
  type SendEmailBinding,
} from "./sender";
export { EmailStore, sendBotEmail, type SendBotEmailResult } from "./store";
export { emailTools, type EmailToolPort } from "./tools";
export { emailSenderFor, emailConfig, RESEND_KEY_NAME } from "./config";
