import { CircleCheck } from "lucide-react";
import { useState } from "react";
import { ThreadCard } from "../card/thread-card";
import { Button } from "../ui/button";
import { InputGroup, InputGroupInput } from "../ui/input-group";
import { Spinner } from "../ui/spinner";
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
          <span className="flex items-center gap-1.5">
            <CircleCheck className="size-4" aria-hidden />
            {message ?? "Saved to your Vault."}
          </span>
        }
      />
    );
  }
  return (
    <ThreadCard className={className} title={title} description={description}>
      <form
        className="flex items-start gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className="flex flex-1 flex-col gap-1.5">
          <InputGroup>
            <InputGroupInput
              type="password"
              autoComplete="off"
              spellCheck={false}
              aria-label={title}
              placeholder={placeholder}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              disabled={status === "saving"}
              aria-invalid={status === "error" ? true : undefined}
            />
          </InputGroup>
          {status === "error" && message ? <p className="text-destructive">{message}</p> : null}
        </div>
        <Button type="submit" disabled={!value || status === "saving"}>
          {status === "saving" ? <Spinner data-icon="inline-start" aria-hidden /> : null}
          Save
        </Button>
      </form>
    </ThreadCard>
  );
}
