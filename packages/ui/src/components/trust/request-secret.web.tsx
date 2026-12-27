import { CircleCheck } from "lucide-react";
import { useId } from "react";
import { ThreadCard } from "../card/thread-card";
import { Button } from "../ui/button";
import { InputGroup, InputGroupInput } from "../ui/input-group";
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
  const id = useId();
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
          form.submit();
        }}
      >
        {extraField ? (
          <div className="flex w-full flex-col gap-1.5">
            <InputGroup>
              <InputGroupInput
                type="text"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                aria-label={extraField.label}
                placeholder={extraField.label}
                value={form.extra}
                onChange={(e) => form.changeExtra(e.target.value)}
                disabled={form.busy}
                aria-invalid={form.extraError ? true : undefined}
                aria-describedby={form.extraError ? `${id}-extra` : undefined}
              />
            </InputGroup>
            {form.extraError ? (
              <p id={`${id}-extra`} role="alert" className="text-destructive">
                {form.extraError}
              </p>
            ) : null}
          </div>
        ) : null}
        <div className="flex min-w-48 flex-1 flex-col gap-1.5">
          <InputGroup>
            <InputGroupInput
              type="password"
              autoComplete="off"
              spellCheck={false}
              aria-label={extraField ? placeholder : title}
              placeholder={placeholder}
              value={form.value}
              onChange={(e) => form.changeValue(e.target.value)}
              disabled={form.busy}
              aria-invalid={status === "error" || form.valueError ? true : undefined}
              aria-describedby={form.valueError ? `${id}-value` : undefined}
            />
          </InputGroup>
          {form.valueError ? (
            <p id={`${id}-value`} role="alert" className="text-destructive">
              {form.valueError}
            </p>
          ) : null}
        </div>
        <Button
          type="submit"
          className="my-1"
          disabled={form.blocked}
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
            disabled={form.busy}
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
