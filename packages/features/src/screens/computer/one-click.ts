import { useRef } from "react";

interface Mutation<V, R> {
  mutate: (variables: V, options?: { onSuccess?: (result: R) => void; onSettled?: () => void }) => void;
}

/**
 * One click sends one request. `isPending` changes only after the next render, so a double click can
 * pass it. The next request can start after the answer.
 */
export function useOneClick<V, R>(mutation: Mutation<V, R>) {
  const busy = useRef(false);
  return (variables: V, onSuccess?: (result: R) => void) => {
    if (busy.current) return;
    busy.current = true;
    mutation.mutate(variables, {
      ...(onSuccess ? { onSuccess } : {}),
      onSettled: () => {
        busy.current = false;
      },
    });
  };
}
