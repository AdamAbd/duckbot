import { SurfaceQuote } from "@duckbot/domain";
import { useCallback, useState } from "react";
import { useUserText } from "../../app/config";
import type { UserText } from "../../app/user-text";

/** `draftKey`: the key of the Composer draft. */
export const quoteKey = (draftKey: string) => `${draftKey}.quote`;

function load(saved: string | null): SurfaceQuote | undefined {
  if (!saved) return undefined;
  try {
    return SurfaceQuote.safeParse(JSON.parse(saved)).data;
  } catch {
    return undefined;
  }
}

export function saveQuoteDraft(userText: UserText, draftKey: string, quote: SurfaceQuote | undefined): void {
  userText.set(quoteKey(draftKey), quote ? JSON.stringify(quote) : "");
}

/** The Quote of the draft. It stays on the device with the text of the draft. */
export function useQuoteDraft(draftKey: string) {
  const userText = useUserText();
  const [quote, setQuote] = useState(() => load(userText.get(quoteKey(draftKey))));
  const change = useCallback(
    (next: SurfaceQuote | undefined) => {
      setQuote(next);
      saveQuoteDraft(userText, draftKey, next);
    },
    [draftKey, userText],
  );
  return [quote, change] as const;
}
