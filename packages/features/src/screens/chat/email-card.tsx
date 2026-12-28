import type { IncomingEmail } from "@duckbot/domain";
import { ChatTurn, EmailCard, FilePreview, MessageActions } from "@duckbot/ui";
import { useState } from "react";
import { dayKey, hm, shortDay, useTimezone } from "../desk/shared";
import { emailActions } from "./message-actions";

/** An incoming email in the chat of a Bot. Everything in it comes from outside, so it stays plain text. */
export function IncomingEmailCard({ email, createdAt }: { email: IncomingEmail; createdAt: number }) {
  const [open, setOpen] = useState(false);
  const zone = useTimezone();
  const at = new Date(createdAt);
  const day = dayKey(at, zone);
  const meta = ["Email", ...(day === dayKey(new Date(), zone) ? [] : [shortDay(day)]), hm(at, zone)].join(" · ");
  const subject = email.subject || "(no subject)";
  // The address always shows: a sender can select any name.
  const from = email.name ? `${email.name} <${email.from}>` : email.from;
  return (
    <ChatTurn>
      <MessageActions
        sender="bot"
        actions={emailActions(`From: ${from}\nTo: ${email.to}\nSubject: ${subject}\n\n${email.text}`)}
        className="w-full rounded-surface focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <EmailCard
          meta={meta}
          subject={subject}
          route={`From ${from} · To ${email.to}`}
          preview={email.text || "This email has no text."}
          onShowEmail={email.text ? () => setOpen(true) : undefined}
        />
      </MessageActions>
      <FilePreview
        open={open}
        onOpenChange={setOpen}
        name={subject}
        meta={`From ${from}`}
        content={{ kind: "text", text: email.text, cut: email.cut }}
      />
    </ChatTurn>
  );
}
