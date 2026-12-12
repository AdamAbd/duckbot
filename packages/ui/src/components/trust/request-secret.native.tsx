import { CircleCheck } from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";
import { COLOR, Icon, Text } from "../../lib/rn";
import { ThreadCard } from "../card/thread-card.native";
import { Button } from "../ui/button.native";
import { Input } from "../ui/input.native";
import { Spinner } from "../ui/spinner.native";
import type { RequestSecretCardProps } from "./request-secret.types";

/**
 * Masked `request_secret` card. The value lives only in this input until Save, then goes to
 * `onSave` and the input is cleared. The component never renders a saved value back.
 */
export function RequestSecretCard({
  title,
  description = "Saved to your Vault. Chat, Memory and logs never see the value.",
  placeholder = "Paste key",
  onSave,
  status = "idle",
  message,
  className,
}: RequestSecretCardProps) {
  const [value, setValue] = useState("");
  const submit = () => {
    if (!value) return;
    onSave?.(value);
    setValue("");
  };
  if (status === "saved") {
    return (
      <ThreadCard
        className={className}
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
    <ThreadCard className={className} title={title} description={description}>
      <View className="flex-row items-start gap-2">
        <View className="flex-1 flex-col gap-1.5">
          <Input
            type="password"
            autoComplete="off"
            autoCorrect={false}
            aria-label={title}
            placeholder={placeholder}
            value={value}
            onValueChange={setValue}
            onSubmitEditing={submit}
            disabled={status === "saving"}
            aria-invalid={status === "error" ? true : undefined}
          />
          {status === "error" && message ? <Text className="text-destructive">{message}</Text> : null}
        </View>
        <Button onPress={submit} disabled={!value || status === "saving"} className="h-9">
          {status === "saving" ? <Spinner className="size-4" color={COLOR.primaryForeground} /> : null}
          Save
        </Button>
      </View>
    </ThreadCard>
  );
}
