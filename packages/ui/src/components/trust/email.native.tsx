import type { ReactNode } from "react";
import { TextInput, View } from "react-native";
import { AUTOFILL, COLOR, Text, cn } from "../../lib/rn";
import { ThreadCard } from "../card/thread-card.native";
import { ApprovalDetails, ApprovalPending } from "./approval.native";
import { Button } from "../ui/button.native";
import { Spinner } from "../ui/spinner.native";
import type { EmailCardProps, EmailSendPreviewProps } from "./email.types";

const previewSurface = "gap-1 rounded-surface border border-border bg-raised p-3 shadow-solid-raised";

function EmailFrame({
  meta,
  title,
  description,
  pending,
  children,
  className,
}: {
  meta?: ReactNode;
  title: string;
  description: string;
  pending?: boolean;
  children: ReactNode;
  className?: string | undefined;
}) {
  return (
    <ThreadCard framed className={className}>
      <View className="gap-0.5 px-3 pt-2.5 pb-3">
        {typeof meta === "string" ? <Text className="text-xs text-muted-foreground">{meta}</Text> : meta}
        <View className="flex-row items-center gap-2">
          <Text className="min-w-0 flex-1 font-semibold">{title}</Text>
          {pending ? <ApprovalPending className="font-medium" /> : null}
        </View>
        <Text className="text-muted-foreground">{description}</Text>
      </View>
      {children}
    </ThreadCard>
  );
}

/** Inbound email in a Bot chat. Read-only: no Approve or Deny. */
export function EmailCard({ meta, subject, route, preview, onShowEmail, className }: EmailCardProps) {
  return (
    <EmailFrame className={className} meta={meta} title={subject} description={route}>
      <View className={previewSurface}>
        <Text numberOfLines={4}>{preview}</Text>
      </View>
      {onShowEmail ? (
        <View className="flex-row p-2">
          <Button variant="ghost" onPress={onShowEmail}>
            Show email
          </Button>
        </View>
      ) : null}
    </EmailFrame>
  );
}

/** The one 3-action card (documented exception): `Send`, `Deny`, then `Edit` (ghost). */
export function EmailSendPreview({
  meta,
  title,
  description,
  to,
  subject,
  body,
  details,
  state,
  edited,
  status = "pending",
  error,
  fixedInput,
  onEdit,
  onBodyChange,
  onCancel,
  onSave,
  onDeny,
  onSend,
  className,
}: EmailSendPreviewProps) {
  const editing = state === "edit";
  const busy = status !== "pending";
  return (
    <EmailFrame className={className} meta={meta} title={title} description={description} pending={!busy}>
      <View className={cn(previewSurface, editing && "border border-ring")}>
        <Text>To: {to}</Text>
        <Text className="text-muted-foreground">Subject: {subject}</Text>
        {editing ? (
          <TextInput
            importantForAutofill={AUTOFILL}
            aria-label="Email body"
            value={body}
            multiline
            onChangeText={(text) => onBodyChange?.(text)}
            placeholderTextColor={COLOR.mutedForeground}
            className="p-0 font-sans text-sm text-muted-foreground"
          />
        ) : (
          <Text className="text-muted-foreground">{body}</Text>
        )}
      </View>
      {details ? <ApprovalDetails details={details} /> : null}
      {state === "limit" ? (
        <Text className="text-destructive">Daily email limit reached. Send again tomorrow.</Text>
      ) : null}
      {error ? (
        <Text role="alert" className="text-destructive">
          {error}
        </Text>
      ) : null}
      {editing ? (
        <View className="flex-row flex-wrap items-center gap-2 p-2">
          <Button onPress={onSave}>Save</Button>
          <Button variant="outline" onPress={onCancel}>
            Cancel
          </Button>
          {edited ? <Text className="text-muted-foreground">Edited by you</Text> : null}
        </View>
      ) : busy ? (
        <View role="status" className="flex-row items-center gap-2 p-2">
          <Spinner className="size-4" />
          <Text className="text-muted-foreground">{status === "denying" ? "Denying…" : "Sending…"}</Text>
        </View>
      ) : (
        <View className="flex-row flex-wrap items-center gap-2 p-2">
          <Button onPress={onSend} disabled={state === "limit"}>
            {fixedInput ? "Approve send" : "Send"}
          </Button>
          <Button variant="outline" onPress={onDeny}>
            Deny
          </Button>
          {fixedInput ? null : (
            <Button className="ml-auto" variant="ghost" onPress={onEdit}>
              Edit
            </Button>
          )}
        </View>
      )}
    </EmailFrame>
  );
}
