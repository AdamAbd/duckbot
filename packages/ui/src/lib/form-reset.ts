import * as React from "react";

/**
 * The value of a form control. Base UI does not follow the reset of a form, so this goes back to the first value.
 * Put `ref` on an element of the control.
 */
export function useFormValue<Value>(
  value: Value | undefined,
  defaultValue: Value,
  onChange: ((value: Value) => void) | undefined,
) {
  const [own, setOwn] = React.useState(defaultValue);
  const current = value ?? own;
  const change = (next: Value) => {
    if (value === undefined) setOwn(next);
    onChange?.(next);
  };
  const [element, ref] = React.useState<HTMLElement | null>(null);
  const initial = React.useRef(current);
  const onReset = React.useRef(() => {});
  React.useLayoutEffect(() => {
    onReset.current = () => {
      if (current !== initial.current) change(initial.current);
    };
  });
  React.useEffect(() => {
    const form = element instanceof HTMLInputElement ? element.form : element?.closest("form");
    const reset = () => onReset.current();
    form?.addEventListener("reset", reset);
    return () => form?.removeEventListener("reset", reset);
  }, [element]);
  return { current, change, ref };
}
