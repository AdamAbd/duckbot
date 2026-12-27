import { CircleCheck } from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";
import { Icon, Text } from "../../lib/rn";
import { ThreadCard } from "../card/thread-card.native";
import { Button } from "../ui/button.native";
import { Input } from "../ui/input.native";
import type { RequestSecretCardProps } from "./request-secret.types";

/**
 * Masked `request_secret` card. The value lives only in this input until Save, then goes to
 * `onSave` and the input is cleared. The component never renders a saved value back.
 */
export function RequestSecretCard({
  meta,
  title,
  description = "Saved to your Vault. Chat, Memory and logs never see the value.",
  placeholder = "Paste key",
  host,
  onSave,
  onCancel,
  status = "idle",
  message,
  className,
}: RequestSecretCardProps) {
  const [value, setValue] = useState("");
  const busy = status === "saving" || status === "cancelling";
  const submit = () => {
    if (!value || busy) return;
    onSave?.(value);
    setValue("");
  };
  if (status === "saved") {
    return (
      <ThreadCard
        className={className}
        meta={meta}
        title={title}
        description={
          <View className="flex-row items-center gap-1.5">
            <Icon as={CircleCheck} className="text-muted-foreground" />
            <Text className="text-muted-foreground">{message ?? "Saved to your Vault."}</Text>
          </View>
        }
      />
    );
  }
  return (
    <ThreadCard
      className={className}
      meta={meta}
      title={title}
      description={
        host ? (
          <>
            <Text className="text-muted-foreground">{description}</Text>
            <Text className="text-muted-foreground">Used only with {host}</Text>
          </>
        ) : (
          description
        )
      }
    >
      <View className="flex-row flex-wrap items-start gap-2">
        <View className="min-w-48 flex-1 flex-col gap-1.5">
          <Input
            type="password"
            autoComplete="off"
            autoCorrect={false}
            aria-label={title}
            placeholder={placeholder}
            value={value}
            onValueChange={setValue}
            onSubmitEditing={submit}
            disabled={busy}
            aria-invalid={status === "error" ? true : undefined}
          />
          {status === "error" && message ? <Text className="text-destructive">{message}</Text> : null}
        </View>
        <Button
          onPress={submit}
          disabled={!value || busy}
          loading={status === "saving"}
          loadingLabel="Saving…"
          className="h-9"
        >
          Save
        </Button>
        {onCancel ? (
          <Button
            variant="outline"
            onPress={onCancel}
            disabled={busy}
            loading={status === "cancelling"}
            loadingLabel="Closing…"
            className="h-9"
          >
            Not now
          </Button>
        ) : null}
      </View>
    </ThreadCard>
  );
}
