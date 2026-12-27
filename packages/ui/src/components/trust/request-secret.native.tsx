import { CircleCheck } from "lucide-react-native";
import { View } from "react-native";
import { Icon, Text } from "../../lib/rn";
import { ThreadCard } from "../card/thread-card.native";
import { Button } from "../ui/button.native";
import { Input } from "../ui/input.native";
import type { RequestSecretCardProps } from "./request-secret.types";
import { useRequestSecret } from "./use-request-secret";

/**
 * Masked `request_secret` card. The Secret lives only in this input until Save, then goes to
 * `onSave` and the input is cleared. The component never renders a saved value back.
 */
export function RequestSecretCard({
  meta,
  title,
  description = "Saved to your Vault. Chat, Memory and logs never see the value.",
  placeholder = "Paste key",
  host,
  onSave,
  extraField,
  check,
  onCancel,
  status = "idle",
  message,
  className,
}: RequestSecretCardProps) {
  const form = useRequestSecret({ onSave, check, status, message });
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
        {extraField ? (
          <View className="w-full flex-col gap-1.5">
            <Input
              autoComplete="off"
              autoCorrect={false}
              autoCapitalize="none"
              aria-label={extraField.label}
              placeholder={extraField.label}
              value={form.extra}
              onValueChange={form.changeExtra}
              disabled={form.busy}
              aria-invalid={form.extraError ? true : undefined}
            />
            {form.extraError ? <Text className="text-destructive">{form.extraError}</Text> : null}
          </View>
        ) : null}
        <View className="min-w-48 flex-1 flex-col gap-1.5">
          <Input
            type="password"
            autoComplete="off"
            autoCorrect={false}
            aria-label={extraField ? placeholder : title}
            placeholder={placeholder}
            value={form.value}
            onValueChange={form.changeValue}
            onSubmitEditing={form.submit}
            disabled={form.busy}
            aria-invalid={status === "error" || form.valueError ? true : undefined}
          />
          {form.valueError ? <Text className="text-destructive">{form.valueError}</Text> : null}
        </View>
        <Button
          onPress={form.submit}
          disabled={form.blocked}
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
            disabled={form.busy}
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
