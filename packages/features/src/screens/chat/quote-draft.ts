import { Quote } from "@duckbot/domain";
import { useCallback, useState } from "react";
import { useUserText } from "../../app/config";

/** `draftKey`: the key of the Composer draft. */
export const quoteKey = (draftKey: string) => `${draftKey}.quote`;

function load(saved: string | null): Quote | undefined {
  if (!saved) return undefined;
  try {
    return Quote.safeParse(JSON.parse(saved)).data;
  } catch {
    return undefined;
  }
}

/** The Quote of the draft. It stays on the device with the text of the draft. */
export function useQuoteDraft(draftKey: string) {
  const userText = useUserText();
  const [quote, setQuote] = useState(() => load(userText.get(quoteKey(draftKey))));
  const change = useCallback(
    (next: Quote | undefined) => {
      setQuote(next);
      userText.set(quoteKey(draftKey), next ? JSON.stringify(next) : "");
    },
    [draftKey, userText],
  );
  return [quote, change] as const;
}
