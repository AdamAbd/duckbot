import { TextInput, View } from "react-native";
import { AUTOFILL, COLOR, Text, cn } from "../../lib/rn";
import { ThreadCard } from "../card/thread-card.native";
import { Button } from "../ui/button.native";
import { Spinner } from "../ui/spinner.native";
import type { EmailCardProps, EmailSendPreviewProps } from "./email.types";

/** Inbound email in a Bot chat. Read-only: no Approve or Deny. */
export function EmailCard({ meta, subject, route, preview, onShowEmail, className }: EmailCardProps) {
  return (
    <ThreadCard className={className} meta={meta} title={subject} description={route}>
      <View className="rounded-surface bg-muted px-3 py-3">
        <Text>{preview}</Text>
      </View>
      <View className="flex-row">
        <Button variant="ghost" onPress={onShowEmail}>
          Show email
        </Button>
      </View>
    </ThreadCard>
  );
}

/** The one 3-action card (documented exception): `Edit` (ghost, left), `Deny` and `Send` (right). */
export function EmailSendPreview({
  title,
  description,
  to,
  subject,
  body,
  state,
  edited,
  status = "pending",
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
    <ThreadCard className={className} title={title} description={description}>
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
      {state === "limit" ? (
        <Text className="text-destructive">Daily email limit reached. Send again tomorrow.</Text>
      ) : null}
      {editing ? (
        <View className="flex-row items-center gap-2">
          <Text className="flex-1 text-muted-foreground">{edited ? "Edited by you" : ""}</Text>
          <Button variant="outline" onPress={onCancel}>
            Cancel
          </Button>
          <Button onPress={onSave}>Save</Button>
        </View>
      ) : busy ? (
        <View role="status" className="flex-row items-center justify-end gap-2">
          <Spinner className="size-4" />
          <Text className="text-muted-foreground">{status === "denying" ? "Denying…" : "Sending…"}</Text>
        </View>
      ) : (
        <View className="flex-row items-center gap-2">
          <View className="flex-1 flex-row">
            <Button variant="ghost" onPress={onEdit}>
              Edit
            </Button>
          </View>
          <Button variant="outline" onPress={onDeny}>
            Deny
          </Button>
          <Button onPress={onSend} disabled={state === "limit"}>
            Send
          </Button>
        </View>
      )}
    </ThreadCard>
  );
}
