import { useState } from "react";
import type { RequestSecretCardProps, RequestSecretErrors } from "./request-secret.types";

/** Values and errors of the Request Secret Card, the same on web and native. */
export function useRequestSecret({
  onSave,
  check,
  status,
  message,
}: Pick<RequestSecretCardProps, "onSave" | "check" | "status" | "message">) {
  const [value, setValue] = useState("");
  const [extra, setExtra] = useState("");
  const [errors, setErrors] = useState<RequestSecretErrors>({});
  const busy = status === "saving" || status === "cancelling";
  return {
    value,
    extra,
    busy,
    /** With `check`, Save explains an empty field. Without it, Save waits for a value. */
    blocked: busy || (!check && !value),
    valueError: errors.value ?? (status === "error" ? message : undefined),
    extraError: errors.extra,
    changeValue: (next: string) => {
      setValue(next);
      setErrors(({ extra }) => (extra ? { extra } : {}));
    },
    changeExtra: (next: string) => {
      setExtra(next);
      setErrors(({ value }) => (value ? { value } : {}));
    },
    submit: () => {
      if (busy || (!check && !value)) return;
      const found = check?.(value, extra) ?? {};
      setErrors(found);
      if (found.value || found.extra) return;
      onSave?.(value, extra);
      setValue("");
    },
  };
}
