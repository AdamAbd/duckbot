import { useState } from "react";
import type { RequestSecretCardProps, RequestSecretErrors } from "./request-secret.types";

/** Values and errors of the Request Secret Card, the same on web and native. */
export function useRequestSecret({
  onSave,
  onCancel,
  check,
  status,
  message,
}: Pick<RequestSecretCardProps, "onSave" | "onCancel" | "check" | "status" | "message">) {
  const [value, setValue] = useState("");
  const [extra, setExtra] = useState("");
  const [errors, setErrors] = useState<RequestSecretErrors>({});
  // The message is about the last try. It goes away when the User enters a new value.
  const [edited, setEdited] = useState(false);
  const failed = status === "error" && !edited;
  const busy = status === "saving" || status === "cancelling";
  return {
    value,
    extra,
    busy,
    /** With `check`, Save explains an empty field. Without it, Save waits for a value. */
    blocked: busy || (!check && !value),
    valueError: errors.value ?? (failed ? message : undefined),
    valueInvalid: failed || Boolean(errors.value),
    extraError: errors.extra,
    changeValue: (next: string) => {
      setValue(next);
      setEdited(true);
      setErrors(({ extra }) => (extra ? { extra } : {}));
    },
    changeExtra: (next: string) => {
      setExtra(next);
      setErrors(({ value }) => (value ? { value } : {}));
    },
    cancel: () => {
      setEdited(false);
      onCancel?.();
    },
    submit: () => {
      if (busy || (!check && !value)) return;
      const found = check?.(value, extra) ?? {};
      setErrors(found);
      if (found.value || found.extra) return;
      setEdited(false);
      onSave?.(value, extra);
      setValue("");
    },
  };
}
