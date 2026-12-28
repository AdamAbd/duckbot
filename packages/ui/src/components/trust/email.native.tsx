import { TextInput, View } from "react-native";
import { AUTOFILL, COLOR, Text, cn } from "../../lib/rn";
import { ThreadCard } from "../card/thread-card.native";
import { ApprovalDetails, ApprovalPending } from "./approval.native";
import { Button } from "../ui/button.native";
import { Spinner } from "../ui/spinner.native";
import type { EmailCardProps, EmailSendPreviewProps } from "./email.types";

/** Inbound email in a Bot chat. Read-only: no Approve or Deny. */
export function EmailCard({ meta, subject, route, preview, onShowEmail, className }: EmailCardProps) {
  return (
    <ThreadCard className={className} meta={meta} title={subject} description={route}>
      <View className="rounded-surface bg-muted px-3 py-3">
        <Text numberOfLines={4}>{preview}</Text>
      </View>
      {onShowEmail ? (
        <View className="flex-row">
          <Button variant="ghost" onPress={onShowEmail}>
            Show email
          </Button>
        </View>
      ) : null}
    </ThreadCard>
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
    <ThreadCard
      className={className}
      meta={
        <>
          {meta}
          {busy ? null : <ApprovalPending />}
        </>
      }
      title={title}
      description={description}
    >
      <View className={cn("flex-col gap-1 rounded-surface bg-muted px-3 py-3", editing && "border border-ring")}>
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
        <View className="flex-row flex-wrap items-center gap-2">
          <Button onPress={onSave}>Save</Button>
          <Button variant="outline" onPress={onCancel}>
            Cancel
          </Button>
          {edited ? <Text className="text-muted-foreground">Edited by you</Text> : null}
        </View>
      ) : busy ? (
        <View role="status" className="flex-row items-center gap-2">
          <Spinner className="size-4" />
          <Text className="text-muted-foreground">{status === "denying" ? "Denying…" : "Sending…"}</Text>
        </View>
      ) : (
        <View className="flex-row flex-wrap items-center gap-2">
          <Button onPress={onSend} disabled={state === "limit"}>
            Send
          </Button>
          <Button variant="outline" onPress={onDeny}>
            Deny
          </Button>
          <Button variant="ghost" onPress={onEdit}>
            Edit
          </Button>
        </View>
      )}
    </ThreadCard>
  );
}
