import { CircleCheck } from "lucide-react";
import { useState } from "react";
import { ThreadCard } from "../card/thread-card";
import { Button } from "../ui/button";
import { InputGroup, InputGroupInput } from "../ui/input-group";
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
          <span className="flex items-center gap-1.5">
            <CircleCheck className="size-4" aria-hidden />
            {message ?? "Saved to your Vault."}
          </span>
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
            <p>{description}</p>
            <p className="[overflow-wrap:anywhere]">Used only with {host}</p>
          </>
        ) : (
          description
        )
      }
    >
      <form
        className="flex flex-wrap items-start gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className="flex min-w-48 flex-1 flex-col gap-1.5">
          <InputGroup>
            <InputGroupInput
              type="password"
              autoComplete="off"
              spellCheck={false}
              aria-label={title}
              placeholder={placeholder}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              disabled={busy}
              aria-invalid={status === "error" ? true : undefined}
            />
          </InputGroup>
          {status === "error" && message ? (
            <p role="alert" className="text-destructive">
              {message}
            </p>
          ) : null}
        </div>
        <Button
          type="submit"
          className="my-1"
          disabled={!value || busy}
          loading={status === "saving"}
          loadingLabel="Saving…"
        >
          Save
        </Button>
        {onCancel ? (
          <Button
            type="button"
            className="my-1"
            variant="outline"
            onClick={onCancel}
            disabled={busy}
            loading={status === "cancelling"}
            loadingLabel="Closing…"
          >
            Not now
          </Button>
        ) : null}
      </form>
    </ThreadCard>
  );
}
